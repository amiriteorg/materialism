// Changes we need in MuTracer until they are part of it. Each one is a small, exact replacement, and the build stops when
// the text isn't there any more: then a new version of MuTracer has changed, and somebody has to look.
import type { Plugin } from 'vite'

interface Patch {
  file: RegExp
  why: string
  replace: [string, string][]
}

const PATCHES: Patch[] = [
  {
    file: /mutracer\/lib\/renderer\/wgsl\/chunks\/rayTraceCore\.wgsl\.js$/,
    why: 'Remembers that light has bounced off something since it left the camera. And lets it go further than 10 metres.',
    replace: [
      ['\nisNextRefraction:bool,', '\nhasBounced:bool,\nisNextRefraction:bool,'],
      ['const RAY_MAX_DISTANCE=9999.0;', 'const RAY_MAX_DISTANCE=1e20;'],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/glsl\/chunks\/rayTraceCore\.glsl\.js$/,
    why: 'The same for WebGL: more than 10 metres.',
    replace: [['#define RAY_MAX_DISTANCE 9999.0', '#define RAY_MAX_DISTANCE 1e20']],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/chunks\/sampleMaterial\.wgsl\.js$/,
    why: 'The same.',
    replace: [
      ['(*path).isNextRefraction=isNextRefraction;', '(*path).isNextRefraction=isNextRefraction;\n(*path).hasBounced=(*path).hasBounced|!isNextRefraction;'],
      ['(*path).isNextRefraction=false;', '(*path).isNextRefraction=false;\n(*path).hasBounced=true;'],
      ['if(isSurface&(cosThetaL<0.0)&(lightSample.sourceType==0u)){', 'if(isSurface&(cosThetaL<0.0)&(lightSample.sourceType==0u)&!(*path).hasBounced){'],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/rayTrace\.compute\.js$/,
    why: 'A surface behind glass is lit by the lamps, not by the backdrop. Only what the camera sees through glass is the backdrop. And light that comes through the empty part of a label has to reach a lamp to count, it can also meet another part.',
    replace: [
      ['if(sampleIgnored){\nreturn;\n}', 'if(sampleIgnored&&(*path).fromEye){\nreturn;\n}'],
      ['let hL=cm(3u)<(*ma).alpha;', 'let hL=true;'],
      ['*depth=*depth+1;\n}', 'if(!sampleIgnored){*depth=*depth+1;}\n}'],
      ['if((*path).isNextRefraction){\n\nlet bg=cU(\n(*path).ray,\n(*si).spectralChannel\n);\nlet cQ=', 'if((*path).isNextRefraction&&!(*path).hasBounced){\n\nlet bg=cU(\n(*path).ray,\n(*si).spectralChannel\n);\nlet cQ='],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/compose\.frag\.wgsl\.js$/,
    why: 'The noise filter can draw a coloured line along the edge of an even backdrop. Where every point around one has its colour there is no noise, so near the edge such a point stays as it is. And the backdrop can get darker away from the product. We grade pictures ourselves, so the numbers for grading are free to carry that: how much, and how much larger the canvas is than the picture.',
    replace: [
      [
        'fn fm(kc:vec3f)->vec3f{\n',
        `fn backdropShade(at:vec2f)->f32{
return 1.0-colorGradingParams.w*0.75*smoothstep(0.0,1.4,length((at-vec2f(0.5))*colorGradingParams.xy)/0.72);
}
fn fm(kc:vec3f)->vec3f{
if(colorGradingParams.x>=1.0){return max(kc,vec3f(0.0));}
`,
      ],
      ['let qY=linearToSrgb(max(flatBackgroundColor.rgb,vec3f(0.0)));', 'let qY=linearToSrgb(max(flatBackgroundColor.rgb,vec3f(0.0)))*backdropShade(vec2f(uv)/vec2f(colorTexRegion()));'],
      ['backgroundColor=linearToSrgb(max(flatBackgroundColor.rgb,vec3f(0.0)))+xO;', 'backgroundColor=linearToSrgb(max(flatBackgroundColor.rgb,vec3f(0.0)))*backdropShade(vec2f(uv)/vec2f(colorTexRegion()))+xO;'],
      [
        'let linear=max(denoised.rgb,vec3f(0.0));',
        `let raw=load_composedTex(uv,0);
let last=vec2i(composedTexRegion())-vec2i(1);
let toEdge=min(vec2i(uv),last-vec2i(uv));
var even=min(toEdge.x,toEdge.y)<32;
for(var i=0;i<49&&even;i++){
let near=clamp(vec2i(uv)+vec2i(i%7,i/7)-vec2i(3),vec2i(0),last);
even=all(abs(load_composedTex(near,0)-raw)<=vec4f(0.004));
}
let linear=max(select(denoised.rgb,raw.rgb,even),vec3f(0.0));`,
      ],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPURenderingPipeline\.js$/,
    why: 'The backdrop can have an exact colour of its own, apart from the light that glass in front of it lets through.',
    replace: [['? [flatColor[0], flatColor[1], flatColor[2], 1]', '? [...(globalThis.exactBackdrops?.get(flatColor.slice(0, 3).join()) ?? flatColor).slice(0, 3), 1]']],
  },
]

export function patchMutracer(): Plugin {
  const done = new Set<string>()
  return {
    name: 'patch-mutracer',
    enforce: 'pre',
    transform(code, id) {
      const patch = PATCHES.find((p) => p.file.test(id.split('?')[0]!))
      if (!patch) return null
      let out = code
      for (const [from, to] of patch.replace) {
        if (!out.includes(from)) throw new Error(`MuTracer has changed: the patch "${patch.why}" doesn't fit ${id}`)
        out = out.replaceAll(from, to)
      }
      done.add(id)
      return { code: out, map: null }
    },
    buildEnd(error) {
      if (!error && this.meta.watchMode === false && done.size > 0 && done.size !== PATCHES.length) throw new Error('Not every patch for MuTracer was used')
    },
  }
}

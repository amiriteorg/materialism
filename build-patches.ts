// Changes we need in MuTracer until they are part of it. Each one is a small, exact replacement, and the build stops when
// the text isn't there any more: then a new version of MuTracer has changed, and somebody has to look.
import type { Plugin } from 'vite'

interface Patch {
  file: RegExp
  why: string
  replace: [string, string][]
}

/**
 * What a real lens does to a ray, see src/core/optics.ts. The numbers come from glassOf() there.
 * glass0: how much it bends, blades, how round they are, how wide blurred lights are. glass1: from a place in the picture to
 * one where a corner is 1, how much the tube hides, how wide it is. glass2: the rim of blurred lights, how much darker the
 * corners get, and whether what the tube hides makes them darker too.
 */
const LENS = `fn lensBend(uv:vec2f)->vec2f{
let p=(uv-vec2f(0.5))*cameraUniform.glass1.xy;
return vec2f(0.5)+(uv-vec2f(0.5))*(1.0+cameraUniform.glass0.x*dot(p,p));
}
fn lensPoint(u:vec2f,uv:vec2f,weight:ptr<function,f32>)->vec2f{
let hides=(uv-vec2f(0.5))*cameraUniform.glass1.xy*cameraUniform.glass1.z;
let blades=cameraUniform.glass0.y;
var at=vec2f(0.0);
for(var i=0;i<6;i++){
at=lc(fract(u+f32(i)*vec2f(0.754877666,0.569840291)));
if(blades>2.5){
let part=6.28318531/blades;
let turn=atan2(at.y,at.x)+0.4;
at*=mix(cos(0.5*part)/cos(turn-part*floor(turn/part)-0.5*part),1.0,cameraUniform.glass0.z);
}
if(length(at+hides)<=max(1.0,cameraUniform.glass1.w)||cameraUniform.glass1.z==0.0){break;}
if(cameraUniform.glass2.z>0.5){*weight=0.0;break;}
}
*weight*=max(0.0,1.0+cameraUniform.glass2.x*(2.0*dot(at,at)-1.0));
return at*vec2f(select(1.0,cameraUniform.glass0.w,cameraUniform.glass0.w>0.0),1.0);
}
`

/** Grain as it is in film: soft little clouds, not single points. From -0.5 to 0.5. */
const GRAIN = `
fn filmHash(p:vec2f)->f32{
var q=fract(p.xyx*vec3f(0.1031,0.1030,0.0973));
q+=dot(q,q.yzx+33.33);
return fract((q.x+q.y)*q.z);
}
fn filmCloud(p:vec2f)->f32{
let c=floor(p);
let f=p-c;
let s=f*f*(3.0-2.0*f);
return mix(mix(filmHash(c),filmHash(c+vec2f(1.0,0.0)),s.x),mix(filmHash(c+vec2f(0.0,1.0)),filmHash(c+vec2f(1.0,1.0)),s.x),s.y)-0.5;
}
fn filmGrain(p:vec2f)->f32{
return 0.6*filmCloud(p)+0.6*filmCloud(vec2f(0.8*p.x-0.6*p.y,0.6*p.x+0.8*p.y)*1.7+vec2f(17.3,5.9));
}
`

const PATCHES: Patch[] = [
  {
    file: /mutracer\/lib\/renderer\/wgsl\/chunks\/common\.wgsl\.js$/,
    why: 'How far above a surface the next ray starts. It was worked out for each direction alone: next to nothing for paper that lies at height zero, two metres away. The ray hit the paper again, and a line was drawn where it begins to bend. Now the largest distance counts for all three. And how far away the ray came from: that is what makes the place it met inexact. Around the zero point the step was too small for a camera two metres away, and paper got a dark square there.',
    replace: [
      ['fn ui(position:vec3f,geometricNormal:vec3f,direction:vec3f)->vec3f{', 'fn ui(position:vec3f,geometricNormal:vec3f,direction:vec3f,start:vec3f)->vec3f{'],
      [
        'let sw=vec3i(256.0*normal);\nlet bits=bitcast<vec3i>(position);\nlet shifted=bitcast<vec3f>(bits+select(sw,-sw,position<vec3f(0.0)));\nreturn select(shifted,position+normal/65536.0,abs(position)<vec3f(1.0/32.0));',
        'let far=max(max(abs(position.x),abs(position.y)),abs(position.z));\nlet away=max(max(abs(start.x),abs(start.y)),abs(start.z));\nreturn position+normal*max(max(far,1.0)/65536.0,away/2097152.0);',
      ],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/chunks\/rayTraceCore\.wgsl\.js$/,
    why: 'Remembers that light has bounced off something since it left the camera. And lets it go further than 10 metres. And the camera has room for what its lens does.',
    replace: [
      ['\nisNextRefraction:bool,', '\nhasBounced:bool,\nisNextRefraction:bool,'],
      ['const RAY_MAX_DISTANCE=9999.0;', 'const RAY_MAX_DISTANCE=1e20;'],
      ['projectionInv: mat4x4<f32>,', 'projectionInv: mat4x4<f32>, glass0: vec4f, glass1: vec4f, glass2: vec4f,'],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/glsl\/chunks\/rayTraceCore\.glsl\.js$/,
    why: 'The same for WebGL: more than 10 metres.',
    replace: [['#define RAY_MAX_DISTANCE 9999.0', '#define RAY_MAX_DISTANCE 1e20']],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/chunks\/sampleMaterial\.wgsl\.js$/,
    why: 'The same. And light that goes on from a surface starts as far from it as light that goes to a lamp. Half a micrometre is nothing for a balcony of three metres: it hit the same surface again, and an even wall got stripes.',
    replace: [
      ['(*path).ray.o=(*si).position+EPS*cT;\n', 'let cameFrom=(*path).ray.o;\n(*path).ray.o=ui((*si).position,(*si).faceNormal,cT,cameFrom);\n'],
      ['eZ=ui((*si).position,(*si).faceNormal,lightDir);', 'eZ=ui((*si).position,(*si).faceNormal,lightDir,(*path).ray.o);'],
      ['(*path).ray.o=(*si).position+EPS*select(-${originalFace}, ${originalFace},dot(${originalFace},cT)>=0.0);', '(*path).ray.o=ui((*si).position,${originalFace},cT,cameFrom);'],
      ['(*path).isNextRefraction=isNextRefraction;', '(*path).isNextRefraction=isNextRefraction;\n(*path).hasBounced=(*path).hasBounced|!isNextRefraction;'],
      ['(*path).isNextRefraction=false;', '(*path).isNextRefraction=false;\n(*path).hasBounced=true;'],
      ['if(isSurface&(cosThetaL<0.0)&(lightSample.sourceType==0u)){', 'if(isSurface&(cosThetaL<0.0)&(lightSample.sourceType==0u)&!(*path).hasBounced){'],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/chunks\/intersect\.wgsl\.js$/,
    why: 'Where a picture begins again was decided once for all pictures of a material, by the size of its finish. Fingerprints have a size of their own, so only a corner of them was seen, again and again like tiles. Every picture begins again by itself anyway.',
    replace: [['if(uvProjection== ${uvProjectionConstants.triplanar}){\nuv=fract(uv);\n}\n', '']],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/chunks\/intersectionAlpha\.wgsl\.js$/,
    why: 'The same for the shadow of what has holes.',
    replace: [['if(uvProjection== ${uvProjectionConstants.triplanar}){\nuv=fract(uv);\n}\n', '']],
  },
  {
    file: /mutracer\/lib\/renderer\/glsl\/chunks\/uvProjection\.glsl\.js$/,
    why: 'The same for WebGL.',
    replace: [['return fract(uv*uvScale);', 'return uv*uvScale;']],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/chunks\/openPbrBsdf\.wgsl\.js$/,
    why: 'Whoever sees the back of a surface is inside the part, it thought, where light can only leave at a steep angle. The back of a sheet without a thickness was a white mirror, and so was a whole part whose faces point inwards. Nobody can be inside a material that lets no light in: its back looks like its front.',
    replace: [
      [
        'fn bX(\ntangent:vec3f,\nmaterial:OpenPbrResolvedMaterial,\nbF:vec3f,\nnormal:vec3f\n)->OpenPbrPreparedBsdf{\n',
        'fn bX(\ntangent:vec3f,\ngiven:OpenPbrResolvedMaterial,\nbF:vec3f,\nnormal:vec3f\n)->OpenPbrPreparedBsdf{\nvar material=given;\nif(material.inside&&(material.baseMetalness>=1.0||(material.transmissionWeight<=0.0&&material.subsurfaceWeight<=0.0))){material.inside=false;material.relativeIor=1.0/material.specularIor;}\n',
      ],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/glsl\/chunks\/openPbrBsdf\.glsl\.js$/,
    why: 'The same for WebGL: the back of a material that lets no light in looks like its front.',
    replace: [
      [
        'OpenPbrPreparedBsdf bX(\nvec3 tangent,\nOpenPbrResolvedMaterial material,\nvec3 bF,\nvec3 normal\n){\n',
        'OpenPbrPreparedBsdf bX(\nvec3 tangent,\nOpenPbrResolvedMaterial material,\nvec3 bF,\nvec3 normal\n){\nif(material.inside&&(material.baseMetalness>=1.0||(material.transmissionWeight<=0.0&&material.subsurfaceWeight<=0.0))){material.inside=false;material.relativeIor=1.0/material.specularIor;}\n',
      ],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/rayTrace\.compute\.js$/,
    why: 'A surface behind glass is lit by the lamps, not by the backdrop. Only what the camera sees through glass is the backdrop. And light that comes through the empty part of a label has to reach a lamp to count, it can also meet another part. Four are the lens: where a ray leaves the camera, through which point of the aperture, and how much light gets there. And the picture of how a lamp in the room glows counted only for light that was sent towards the lamp, not for light that meets it by chance: in a mirror every lamp was an even rectangle.',
    replace: [
      ['if(d!=INF&&!(occluded&&hL)){', 'if(d!=INF&&!(occluded&&hL)){\nif(HAS_SCENE_RECT_LIGHT&&i32(light.litType)==RECT_LIGHT){bE(light,(*path).ray.o+(*path).ray.d*d,light.position-0.5*(light.u+light.v),&lightSample);}'],
      ['if(sampleIgnored){\nreturn;\n}', 'if(sampleIgnored&&(*path).fromEye){\nreturn;\n}'],
      ['let hL=cm(3u)<(*ma).alpha;', 'let hL=true;'],
      ['(*path).ray.o=(*si).position+(*path).ray.d*EPS;', '(*path).ray.o=ui((*si).position,(*si).faceNormal,(*path).ray.d,(*path).ray.o);'],
      ['*depth=*depth+1;\n}', 'if(!sampleIgnored){*depth=*depth+1;}\n}'],
      ['if((*path).isNextRefraction){\n\nlet bg=cU(\n(*path).ray,\n(*si).spectralChannel\n);\nlet cQ=', 'if((*path).isNextRefraction&&!(*path).hasBounced){\n\nlet bg=cU(\n(*path).ray,\n(*si).spectralChannel\n);\nlet cQ='],
      ['fn cW(coord:vec2f)->Ray{\n\nlet origin=cameraUniform.projectionInv', `${LENS}fn cW(coord:vec2f)->Ray{\n\nlet origin=cameraUniform.projectionInv`],
      ['var cam=cW(uv+jitter);', 'var cam=cW(lensBend(uv+jitter));\nvar lensWeight=mix(1.0,pow(max(0.0,-dot(cam.d,normalize(cameraUniform.viewInv[2].xyz))),4.0),cameraUniform.glass2.y);'],
      ['let ud=cameraUniform.apertureRadius*lc(sample2D(CAMERA_LENS));', 'let ud=cameraUniform.apertureRadius*lensPoint(sample2D(CAMERA_LENS),uv+jitter,&lensWeight);'],
      ['if(!(liAndAlpha.x<INF&&liAndAlpha.x>-EPS)){', 'liAndAlpha=vec4f(liAndAlpha.rgb*lensWeight,liAndAlpha.a);\nif(!(liAndAlpha.x<INF&&liAndAlpha.x>-EPS)){'],
      // The noise filter was told that glass is white and nothing else, so it took the scale of a dial behind it for noise. Now
      // it hears of the first surface behind smooth glass, as the makers of the filter advise
      ['${interaction}.albedoSampled= ${material}.transmissionWeight>0.5;', '${interaction}.albedoSampled= ${material}.transmissionWeight>0.5&& ${material}.specularRoughness>0.1;'],
      ['(*si).albedoSampled=(*ma).transmissionWeight>0.5;', '(*si).albedoSampled=(*ma).transmissionWeight>0.5&&(*ma).specularRoughness>0.1;'],
      ['si.albedoSampled=ma.transmissionWeight>0.5;', 'si.albedoSampled=ma.transmissionWeight>0.5&&ma.specularRoughness>0.1;'],
      // It also saw an edge at the horizon, where the floor for the shadow ends and an empty backdrop of the same colour begins,
      // and drew a line there while the product was turned. Now both are the same for it
      ['if(HAS_SHADOW_CATCHER&&outAux.isBlank&&USE_BACKGROUND&&', 'if(HAS_SHADOW_CATCHER&&outAux.isBlank){outAux.albedo=vec3f(1.0);outAux.normal=vec3f(0.0,1.0,0.0);}\nif(HAS_SHADOW_CATCHER&&outAux.isBlank&&USE_BACKGROUND&&'],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/glsl\/rayTrace\.frag\.js$/,
    why: 'The same for WebGL: how a lamp in the room glows, in a mirror too.',
    replace: [['if(d!=INF&&!(occluded&&hL)){', 'if(d!=INF&&!(occluded&&hL)){\n#ifdef HAS_RECT_LIGHTS\nif(int(light.type)==RECT_LIGHT)bE(light,path.ray.o+path.ray.d*d,light.position-0.5*(light.u+light.v),lightSample);\n#endif']],
  },
  {
    file: /mutracer\/lib\/renderer\/wgsl\/aovTrace\.wgsl\.js$/,
    why: 'The noise filter and the quick picture look at what is where. A lens that bends lines puts it somewhere else.',
    replace: [
      ['var ray=cW(uv);', 'var ray=cW(lensBend(uv));'],
      ['let ray=cW(uv);', 'let ray=cW(lensBend(uv));'],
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
var linear=max(select(denoised.rgb,raw.rgb,even),vec3f(0.0));
let whole=vec2f(composedTexRegion());
let fringe=fract(lensParams.x);
if(fringe>0.0&&!even){
let off=vec2f(uv)+vec2f(0.5)-0.5*whole;
let r=2.0*off/length(whole/lensParams.yz);
let by=off*fringe*0.005*dot(r,r);
for(var c=0;c<2;c++){
let to=vec2f(uv)+select(-by,by,c==0);
let base=vec2i(floor(to));
let part=to-floor(to);
var seen=vec3f(0.0);
for(var i=0;i<4;i++){
let corner=vec2i(i&1,i>>1);
let share=mix(vec2f(1.0)-part,part,vec2f(corner));
seen+=max(load_colorTex(clamp(base+corner,vec2i(0),last),0).rgb,vec3f(0.0))*share.x*share.y;
}
if(c==0){linear.r=seen.r;}else{linear.b=seen.b;}
}
}`,
      ],
      [
        'output.color=vec4f(select(vec3f(0.0),encoded,alpha>0.0),alpha);',
        `let grain=floor(lensParams.x)/1000.0;
var film=encoded;
if(grain>0.0){
let at=vec2f(uv)/max(1.0,whole.y/lensParams.z/1100.0);
let same=filmGrain(at);
let own=vec3f(filmGrain(at+vec2f(91.7,13.1)),filmGrain(at+vec2f(37.3,71.9)),filmGrain(at+vec2f(53.9,29.3)));
let bright=clamp(dot(encoded,vec3f(0.2126,0.7152,0.0722)),0.0,1.0);
film=clamp(film+mix(vec3f(same),own,0.3)*grain*0.42*clamp(whole.y/lensParams.z/900.0,0.25,1.0)*(0.25+2.6*bright*(1.0-bright)),vec3f(0.0),vec3f(1.0));
}
output.color=vec4f(select(vec3f(0.0),film,alpha>0.0),alpha);`,
      ],
    ],
  },
  {
    file: /mutracer\/lib\/Engine\.js$/,
    why: 'When a graphics card has no room left, WebGPU throws nothing: it leaves out the work, and the saved picture was empty. It only tells the device, so we count how often. src/view/stage.ts looks at that for each picture, and Render.js for each run of the noise filter, which can go on without one. What is refused while a filter is at work is counted apart. All engines share one device, so they share these numbers too.',
    replace: [
      [
        '_watchDevice(device) {',
        `card = { faults: 0, filtered: 0, filtering: 0 };
    _watchDevice(device) {
        if (!device.card) {
            const card = device.card = { faults: 0, filtered: 0, filtering: 0 };
            device.addEventListener?.('uncapturederror', () => void (card.filtering ? card.filtered++ : card.faults++));
        }
        this.card = device.card;`,
      ],
    ],
  },
  {
    file: /mutracer\/lib\/Render\.js$/,
    why: 'Without WebGPU, a picture was handed to the graphics card in one go. MuTracer never waited for it, so minutes of work stood in line, and a card that was held up for too long gave up. Now it waits for each piece. And after each sample we may let the graphics chip rest, see src/core/rest.ts. The large picture took the place of the quick one after a single filtered sample, and that looked worse: light that comes through glass was only some bright points by then. Now the quick one stays for 8 samples or 0.7 seconds, and where there is none the filter runs again at 8. And a filter that failed was tried again and again without end, while the picture stood still: now `onFilterError` can put another one in its place, also at the end of a saved picture, which keeps its samples. `onFilterLost` does that when it can not be loaded again after the graphics card had stopped. What the graphics card refuses without an error, see Engine.js, counts as a failure too. And in a tab that nobody looks at, a saved picture waits with a clock that goes on, see src/core/shortly.ts.',
    replace: [
      ['this._denoisePending = undefined; this._denoisedSamples = 0; }', 'this._denoisePending = undefined; this._denoisedSamples = 0; this._viewAt = performance.now(); }'],
      [
        '_denoisedSamples = 0;\n    _lastDenoiseTime = 0;',
        `_denoisedSamples = 0;
    _filterErrors = 0;
    onFilterError;
    onFilterLost;
    _goesOn(error) { this._target?.giveBackDenoiser?.(); return !!this.onFilterError?.(error, ++this._filterErrors); }
    async _hasRoom(work) {
        const { card, device } = this._engine, { filtered } = card;
        card.filtering++;
        try {
            const done = await work();
            if (card.filtered !== filtered)
                throw new Error('The graphics card has no room for it.');
            return done;
        }
        catch (error) {
            await device?.queue.onSubmittedWorkDone().catch(() => { });
            // The last errors of this work come a moment after that
            await globalThis.shortly?.();
            throw error;
        }
        finally {
            card.filtering--;
        }
    }
    _lastDenoiseTime = 0;`,
      ],
      [
        'await Promise.all(filters.map(network => network?.prepareForImage?.(width, height, { tileOverlap: this._schedule() === \'converged\' ? undefined : 80 })));',
        `await this._hasRoom(async () => {
                await Promise.all(filters.map(network => network?.prepareForImage?.(width, height, { tileOverlap: this._schedule() === 'converged' ? undefined : 80 })));
                await this._engine.device?.queue.onSubmittedWorkDone();
            });`,
      ],
      [
        "const filter = await this._engine._acquireDenoiser(key, async () => ({ kind: 'oidn', denoiser: await loadOIDNNetwork(this._engine, options) }));",
        `let filter;
            await this._hasRoom(async () => {
                filter = await this._engine._acquireDenoiser(key, async () => ({ kind: 'oidn', denoiser: await loadOIDNNetwork(this._engine, options) }));
                await this._engine.device?.queue.onSubmittedWorkDone();
            }).catch((error) => {
                if (filter)
                    this._engine._releaseDenoiser(filter);
                throw error;
            });`,
      ],
      ['this._filterKey = key;\n', 'this._filterKey = key;\n        this._filterErrors = 0;\n'],
      ['_refreshDenoiser()?.catch(error => this._engine._notifyError(error))', '_refreshDenoiser()?.catch(error => this.onFilterLost ? this.onFilterLost() : this._engine._notifyError(error))'],
      ['this._denoisedSamples = samples;\n', 'this._denoisedSamples = samples;\n                this._filterErrors = 0;\n'],
      [
        'if (revision === this._filterRevision && filter === this._filter && !this._disposed)\n',
        'if (revision === this._filterRevision && filter === this._filter && !this._disposed && !this._goesOn(error))\n',
      ],
      [
        'if (revision === this._denoiseRevision && !this._disposed)\n            this._engine._notifyError(error); }).finally',
        'if (revision === this._denoiseRevision && !this._disposed && !(this._busy && this.onFilterError) && !this._goesOn(error))\n            this._engine._notifyError(error); }).finally',
      ],
      [
        `this._maybeDenoise(true);
                await this._engine._awaitDevice(Promise.resolve(this._denoisePending));
                check();`,
        `for (;;) {
                    check();
                    this._maybeDenoise(true);
                    const revision = this._denoiseRevision;
                    try {
                        await this._engine._awaitDevice(Promise.resolve(this._denoisePending));
                        if (revision === this._denoiseRevision)
                            break;
                    }
                    catch (error) {
                        check();
                        if (revision !== this._denoiseRevision)
                            continue;
                        if (!this._goesOn(error))
                            throw error;
                        this._cancelDenoise();
                    }
                }
                check();`,
      ],
      [
        'const complete = await target.performDenoise?.(filter, undefined, this._schedule(), controller.signal);',
        'const complete = await this._hasRoom(() => target.performDenoise?.(filter, undefined, this._schedule(), controller.signal));',
      ],
      [
        'get _presentable() { return this._complete && (',
        `get _waits() { return !!this._filter && this._schedule() === 'progressive' && this._denoisedSamples === 0 && !!this._fallback?._complete; }
    get _presentable() { return this._complete && !this._waits && (`,
      ],
      ['if (this._denoisedSamples === 0)\n            return 1;', 'if (this._denoisedSamples === 0)\n            return this._waits && performance.now() - this._viewAt < 700 ? Math.min(8, this.maxSamples) : 1;'],
      ['if (sinceUpdate < 500)\n            return this.maxSamples;', 'if (sinceUpdate < 500)\n            return this._denoisedSamples < 8 ? Math.min(8, this.maxSamples) : this.maxSamples;'],
      [
        "'Timed out preparing convergence.');\n                await new Promise(resolve => setTimeout(resolve, 0));",
        "'Timed out preparing convergence.');\n                await (globalThis.shortly?.() ?? new Promise(resolve => setTimeout(resolve, 0)));",
      ],
      [
        'else\n                        await new Promise(resolve => setTimeout(resolve, 0));\n                    if (options.targetBatchTimeMs',
        'else\n                        await (this._engine.display.canvas.pieces?.drawn() ?? globalThis.shortly?.() ?? new Promise(resolve => setTimeout(resolve, 0)));\n                    if (options.targetBatchTimeMs',
      ],
      [
        'batch = desired > batch ? Math.min(desired, batch * 2) : desired;\n                    }',
        'batch = desired > batch ? Math.min(desired, batch * 2) : desired;\n                    }\n                    if (count > before)\n                        await options.rest?.(count);',
      ],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/WebGLRenderingPipeline\.js$/,
    why: 'The same: how long the last piece took is what we measured, not the time to the next frame. Several samples at once only where they fit in one piece. And a piece that fails stops the picture, or it would wait for it without end.',
    replace: [
      ['tileRender.nextTile(elapsedTileTime)', 'tileRender.nextTile(renderer.canvas.pieces ? renderer.canvas.pieces.next(resetAccumulation) : elapsedTileTime)'],
      ['tile.samplesPerFrame = offlineSamplesPerBatch;', 'tile.samplesPerFrame = renderer.canvas.pieces ? Math.min(offlineSamplesPerBatch, tile.samplesPerFrame) : offlineSamplesPerBatch;'],
      ['if (rayTracePass.isInvalid() || renderFailed)', "if (renderer.canvas.pieces && renderFailed)\n            throw new Error('It could not be drawn.');\n        if (rayTracePass.isInvalid() || renderFailed)"],
      ['renderFailed = true;', 'renderFailed = true;\n            if (renderer.canvas.pieces) throw error;'],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/TileRender\.js$/,
    why: 'The same: in every picture the pieces start small, because nobody knows yet how long this one takes, and then get the size at which the slowest one fits the time. They started with a million points and changed by a few thousand at a time, and the average counted: next to an empty backdrop, glass could take seconds. And with WebGPU the first piece of a new picture had 262,144 points, before anybody knew how long one takes. On the small graphics chip of a laptop that was seconds of work with silicone, and the chip was switched off for it. Now nobody knows how long a view takes until three of its pieces were timed, and so long no piece has more than 196,608 points, or 98,304 when the scene has silicone in it, or what takes 16 ms at the speed of late. After that, the next sample gets none that is larger than what takes 0.35 seconds, or 16,384 points where even those take longer. This also holds when only the camera or a material changed: MuTracer kept the size then, and after an empty backdrop that was seconds for silicone. MuTracer guesses from two or three times how large the pieces can be, and one odd time could make them thirty times larger. Always small would cost a fast card a sixth more time: the size changes after a whole sample, and the first one of a large picture would be hundreds of pieces.',
    replace: [
      // In ms per point. The last time counts at once, but it is only remembered when the next one says the same: a saved
      // picture has one for each sample or for several, and an odd one would make small pieces for the rest of it. What is remembered fades
      // by half in 7 samples. How fast one view was says little about the next one: on a Radeon 890M an empty backdrop, glass
      // and silicone take 0.004, 3 and 7 µs for each point. The picture of a material is made beside the large one, and says
      // nothing about that either. So each renderer has times of its own, and those of all only count for how it begins
      ['const initialProbePixels = 262144;', `const initialProbePixels = 196608;
function speed() {
    let slowest = 0, before = 0;
    return { each: () => Math.max(slowest, before), add(now, first) {
        slowest = Math.max(first ? slowest * 0.9 : slowest, Math.min(now, before));
        before = now;
    } };
}
const card = speed();
const untimed = soft => card.each() > 0 ? clamp(16 / card.each(), 16384, soft ? 98304 : initialProbePixels) : 16384;
function atMost(points, grid, width, height, maxNumTiles) {
    let { columns, rows } = grid;
    while (Math.ceil(width / columns) * Math.ceil(height / rows) > points)
        width / columns > height / rows ? columns++ : rows++;
    const numTiles = columns * rows;
    return numTiles === grid.numTiles || numTiles > maxNumTiles ? grid : { ...grid, columns, rows, numTiles,
        tileWidth: Math.ceil(width / columns), tileHeight: Math.ceil(height / rows), samplesPerFrame: 1 };
}`],
      ['if (!unattainableGrid && !rollback && measured && result.numTiles > numTiles) {', 'result = atMost(late ? untimed(isSoft) : Math.max(16384, 350 / own.each()), result, width, height, maxNumTiles);\n            if (!unattainableGrid && !rollback && measured && result.numTiles > numTiles) {'],
      // Another view begins after a tenth of a second without a change: while something is dragged, one is much like the one
      // before. Its first times can still be those of the view before
      ['reset() {\n            currentTile = -1;\n        },\n        setSize(w, h) {\n            if (', 'reset() {\n            currentTile = -1;\n            if (performance.now() - resetAt > 100) late = 3;\n            resetAt = performance.now();\n        },\n        setSize(w, h) {\n            if ('],
      ['let unattainableGrid;\n    function', 'let unattainableGrid, resetAt = 0, late = 3, isSoft = false;\n    const own = speed();\n    function'],
      ['function nextTile() {\n        currentTile++;\n        const avgTileTime', 'function nextTile(_, soft = false) {\n        currentTile++;\n        if (soft && !isSoft) late = 3;\n        isSoft = soft;\n        const avgTileTime'],
      ['if (currentTile === 0 && timingRevision !== appliedTimingRevision) {', 'const old = timingRevision === appliedTimingRevision;\n        if (currentTile === 0 && (late || !old)) {'],
      ['let result = rollback?.grid ?? getPredictResult(', 'let result = rollback?.grid ?? (old && columns > 0 ? { tileWidth, tileHeight, columns, rows, numTiles, samplesPerFrame } : undefined) ?? getPredictResult('],
      ['function clearPredictionEvidence() {', 'function clearPredictionEvidence() {\n        late = 3;'],
      // Some 5 ms are for starting a piece, and the time of a tiny one says nothing about its points
      ['lastTraceTime = time;\n            lastFrameTraceTimeValidCount++;', 'const points = width * height / (timedColumns * timedRows);\n            if (points >= 4096) {\n                const now = Math.max(time - 5, time / 10) / points;\n                own.add(now, !lastFrameTraceTimeValidCount);\n                card.add(now, !lastFrameTraceTimeValidCount);\n                if (late) late--;\n            }\n            lastTraceTime = time;\n            lastFrameTraceTimeValidCount++;'],
      ['let pixelsPerTile = gl ? pixelsPerTileEstimate(gl) : 600000;', 'let longest = 0, pixelsPerTile = gl ? pixelsPerTileEstimate(gl) : 600000;'],
      ['function reset() {', 'function reset() {\n        longest = 0;\n        if (gl?.canvas.pieces) {\n            pixelsPerTile = Math.min(pixelsPerTile, 65536);\n            if (width) calcTileDimensions();\n        }'],
      ['totalElapsedMs += elapsedFrameMs;', 'totalElapsedMs += elapsedFrameMs;\n            longest = Math.max(longest, elapsedFrameMs);'],
      [
        'const error = desiredMsPerTile - msPerTile;',
        'if (gl?.canvas.pieces) {\n            pixelsPerTile = clamp(pixelsPerTile * clamp(desiredMsPerTile / longest, 0.25, 2), 8192, 1 << 24);\n            longest = 0;\n            return;\n        }\n        const error = desiredMsPerTile - msPerTile;',
      ],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/materialGraph\/slotSources\.js$/,
    why: 'Materials with the same picture share it on the graphics card. Ten boards of one veneer took the place of thirty pictures, and then all of them were made smaller.',
    replace: [['images.has(texture.image) ? texture.image : texture', 'texture.image']],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPURayTraceOutput\.js$/,
    why: 'Where half of a point is backdrop, its light was counted for the other half too. Such points shone, so a blurred horizon became a bright line as soon as bright places had a glow.',
    replace: ['r', 'g', 'b'].map((c) => [`fG(color.${c},normal.a,hit,1.0,true)`, `fG(color.${c},normal.a,\${catcher ? 'max(hit,color.a)' : 'hit'},1.0,true)`]),
  },
  {
    file: /mutracer\/lib\/renderer\/WGPURenderingPipeline\.js$/,
    why: 'The backdrop can have an exact colour of its own, apart from the light that glass in front of it lets through. And the last step knows the coloured edges of the lens and the grain of the film: they come as one number, in place of the temperature. What a noise filter had is given back when it failed: the next one needs the room, and so does reading the picture at the end. And what was refused to it would be missing the next time as well. And when there was no room to read it, that is an error now, not an empty picture.',
    replace: [
      [
        'invalidateDenoisedOutput() { cancelDenoise(); denoiseValid = false; preserveDenoisedOutput = false; }',
        `invalidateDenoisedOutput() { cancelDenoise(); denoiseValid = false; preserveDenoisedOutput = false; },
        giveBackDenoiser() {
            denoiseValid = false;
            for (const key of ['jnlm', 'OIDN color input', 'OIDN raw albedo', 'OIDN raw normal', 'oidnAlbedoEncodePass', 'oidnAlbedoDecodePass', 'oidnNormalSanitizePass', 'denoised conversion', 'compositeDenoiseDisplayPass'])
                scratch.resources.get(key)?.shrink(0);
            if (denoisedBuffer) {
                const buffer = denoisedBuffer;
                denoisedBuffer = undefined;
                void device.queue.onSubmittedWorkDone().catch(() => { }).then(() => buffer.destroy());
            }
        }`,
      ],
      [
        "const bytesPerRow = Math.ceil(width * 16 / 256) * 256;\n            const buffer = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });\n            const encoder = device.createCommandEncoder();\n            const presentationReadback",
        "const bytesPerRow = Math.ceil(width * 16 / 256) * 256;\n            device.pushErrorScope('validation');\n            device.pushErrorScope('out-of-memory');\n            const buffer = device.createBuffer({ size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });\n            const encoder = device.createCommandEncoder();\n            const presentationReadback",
      ],
      [
        "{ buffer, bytesPerRow }, { width, height });\n            device.queue.submit([encoder.finish()]);\n            try {\n                await buffer.mapAsync(GPUMapMode.READ);\n",
        "{ buffer, bytesPerRow }, { width, height });\n            device.queue.submit([encoder.finish()]);\n            const refused = Promise.all([device.popErrorScope(), device.popErrorScope()]).catch(() => []);\n            try {\n                await buffer.mapAsync(GPUMapMode.READ);\n                if ((await refused).some(Boolean))\n                    throw new DOMException('There is no room to read the picture.', 'OperationError');\n",
      ],
      ["{ label: 'denoisedAlpha', type: 'f32', data: 0 }", "{ label: 'denoisedAlpha', type: 'f32', data: 0 },\n{ label: 'lensParams', type: 'vec4f', data: [0, 1, 1, 0] }"],
      // Without the glow of the picture before, until there is a new one
      ['bloomTex: bloomEnabled && bloomPass ? bloomPass.getOutput() : colorTexture', 'bloomTex: (bloomEnabled && bloomPass?.getOutput()) || colorTexture'],
      ['fsDefine: linearToSrgbDefine,', `fsDefine: linearToSrgbDefine + \`${GRAIN}\`,`],
      ["composePass.setUniform('toneMappingParams', [toneMappingMode, vignette]);", "composePass.setUniform('toneMappingParams', [toneMappingMode, vignette]);\ncompositeDenoiseDisplayPass.setUniform('lensParams', [Math.max(0, temperature), Math.max(1, contrast), Math.max(1, saturation), 0]);"],
      ['? [flatColor[0], flatColor[1], flatColor[2], 1]', '? [...(globalThis.exactBackdrops?.get(flatColor.slice(0, 3).join()) ?? flatColor).slice(0, 3), 1]'],
      // Not every browser says how long the graphics card worked: Firefox doesn't. Pieces of 600,000 points were made then. Now
      // it is the time until all pieces that were handed over together are done, for each of them. One question at a time,
      // because some browsers only look now and then what is done, and answer all questions at once
      ['timeQuery ? makeTileRenderWithPredict(WORKGROUP_SIZE) : undefined', 'makeTileRenderWithPredict(WORKGROUP_SIZE)'],
      // It has to know whether there is silicone in the scene, before one piece of it was timed
      ['(tileRenderWithPredict || tileRender).nextTile(elapsedTileTime)', '(tileRenderWithPredict || tileRender).nextTile(elapsedTileTime, rayTracePass._constants.HAS_SUBSURFACE)'],
      ['    function sample(clear, tiles) {', `    let untimed = [], timing = false, doneAt = 0;
    function timePieces() {
        const sent = untimed, last = sent.at(-1);
        untimed = [];
        timing = sent.length > 0;
        if (timing) device.queue.onSubmittedWorkDone().then(() => {
            const now = performance.now(), ms = (now - Math.max(sent[0].at, doneAt)) / sent.length;
            doneAt = now;
            if (!disposed && !isFirstFrame && last.view === tileTimingGeneration && sent[0].view === last.view && sent[0].tiles.join() === last.tiles.join())
                tileRenderWithPredict.setLastTraceTime(ms, ...last.tiles);
            timePieces();
        }, () => { timing = false; });
    }
    function sample(clear, tiles) {`],
      ['device.queue.submit([encoder.finish()]);\n        if (graphTimestamp) {', `device.queue.submit([encoder.finish()]);
        if (!timeQuery) {
            untimed.push({ at: performance.now(), view: tileTimingGeneration, tiles });
            if (!timing) {
                timing = true;
                queueMicrotask(timePieces);
            }
        }
        if (graphTimestamp) {`],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/renderPipeline\.js$/,
    why: 'The room that a large picture needs on the graphics card was kept until the page was loaded again: 4.9 GB after one of 8,192 points. Now it is given back when the picture is done.',
    replace: [['target.dispose();\n        } },', 'target.dispose();\n            scratch?.shrink();\n        } },']],
  },
  {
    file: /mutracer\/lib\/renderer\/ScratchPool\.js$/,
    why: 'The same.',
    replace: [['    getMemoryBytes() {', '    shrink() { for (const item of this.resources.values()) { item.shrink?.(); if (item.owner) item.owner = undefined; } }\n    getMemoryBytes() {']],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPUJNLMDenoiser\.js$/,
    why: 'The same: 2 GB after a picture of 8,192 points, when the good noise filter had no room.',
    replace: [['    reserveCapacity() { }', '    shrink(most = 4e6) { if (this._width * this._height > most) { const old = [...this._guides, ...this._colors]; this._guides = []; this._colors = []; this._width = this._height = 0; void this._device.queue.onSubmittedWorkDone().catch(() => { }).then(() => old.forEach((buffer) => buffer.destroy())); } }\n    reserveCapacity() { }']],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPUScratchBuffer\.js$/,
    why: 'The same. Up to four million points are kept, for the next picture. The rest goes when the graphics card has done what it was given, as everywhere in MuTracer.',
    replace: [['    getMemoryBytes() {', '    shrink(most = 4e6) { if (this.buffer?.size > most * 16) { const { buffer } = this; this.buffer = undefined; void this.device.queue.onSubmittedWorkDone().catch(() => { }).then(() => buffer.destroy()); } }\n    getMemoryBytes() {']],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPUScratchTexture\.js$/,
    why: 'The same.',
    replace: [['    getMemoryBytes() {', '    shrink(most = 4e6) { if (this.texture && this.texture.width * this.texture.height > most) { const { texture } = this; this.texture = undefined; void this.device.queue.onSubmittedWorkDone().catch(() => { }).then(() => texture.destroy()); } }\n    getMemoryBytes() {']],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPUFullQuadPass\.js$/,
    why: 'The same. The next picture sets its size, and gets textures that fit it.',
    replace: [
      [
        '    getMemoryBytes() {',
        `    shrink(most = 4e6) {
        if (this._capacityWidth * this._capacityHeight <= most) return;
        const textures = [...new Set(Object.values(this._outputTextures))].filter((texture) => !this._retainedOutputs.has(texture));
        void this._device.queue.onSubmittedWorkDone().catch(() => { }).then(() => textures.forEach((texture) => texture.destroy()));
        this._outputTextures = {};
        this._capacityWidth = this._capacityHeight = this._width = this._height = 0;
        this._needsUpdateOutputTextures = this._needsUpdatePipeline = true;
    }
    getMemoryBytes() {`,
      ],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPUComputePass\.js$/,
    why: 'The same.',
    replace: [
      [
        '    getMemoryBytes() {',
        `    shrink(most = 4e6) {
        if (this._capacityWidth * this._capacityHeight <= most) return;
        const buffers = Object.values(this._outputBuffers);
        void this._device.queue.onSubmittedWorkDone().catch(() => { }).then(() => buffers.forEach((buffer) => buffer.destroy()));
        this._outputBuffers = {};
        this._capacityWidth = this._capacityHeight = this._width = this._height = 0;
        this._needsUpdatePipeline = true;
    }
    getMemoryBytes() {`,
      ],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPUBloomPass\.js$/,
    why: 'The same for the glow, which had 1.5 GB of its own.',
    replace: [['    getMemoryBytes() {', '    shrink() { for (const pass of [this._brightPass, ...this._downsamplePasses, ...this._blurHPasses, ...this._blurVPasses, ...this._blendPasses]) pass.shrink(); }\n    getMemoryBytes() {']],
  },
  {
    file: /mutracer\/lib\/renderer\/cameraUniform\.js$/,
    why: 'Room for what the lens does.',
    replace: [
      ['focusDistance, projectionInverse) {', 'focusDistance, projectionInverse, glass) {'],
      ['projectionInverse ? 52 : 36', 'projectionInverse ? 64 : 36'],
      ['values.set(projectionInverse, 36);', 'values.set(projectionInverse, 36), glass && values.set(glass, 52);'],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/WGPURayTracePass\.js$/,
    why: 'Hands on what the lens does.',
    replace: [
      ['cameraUniform: this._uniformBuffer(52 * 4)', 'cameraUniform: this._uniformBuffer(64 * 4)'],
      ['this._focusDistance, this._projectionInv)', 'this._focusDistance, this._projectionInv, this._glass)'],
      ['this._focusDistance = camera.focusDistance;', 'this._focusDistance = camera.focusDistance;\nthis._glass = camera.glass;'],
      ['camera.focusDistance !== this._focusDistance)', 'camera.focusDistance !== this._focusDistance || camera.glass !== this._glass)'],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/WebGLFullQuadPass\.js$/,
    why: 'iPhones before iOS 26 have no WebGPU, and their graphics chip can not add to a picture that has 32 bits for each colour. MuTracer adds every sample that way, so all but the first piece of the picture stayed empty, and the program said that it was finished. There each piece is now drawn by itself with 16 bits, which is enough for one sample, and then added to a copy of what was there. That goes one picture at a time, because the oldest ones can not draw four with 32 bits at once.',
    replace: [
      ['import { FrameBuffer, Texture2D, WebGLProgramBindings }', 'import { constants, FrameBuffer, Shader, Texture2D, WebGLProgramBindings }'],
      ['export class WebGLFullQuadPass {', `const sumFragment = new FragmentShader({
    name: 'sum',
    uniforms: { drawn: Shader.uniform('sampler2D'), before: Shader.uniform('sampler2D'), corner: Shader.uniform('ivec2', [0, 0]) },
    main: 'void main(){ivec2 p=ivec2(gl_FragCoord.xy);out_color=min(texelFetch(drawn,p,0),vec4(65504.0))+texelFetch(before,p-corner,0);}',
});
// All that add share these, for they do it one after the other. They are as large as the picture, so they go with it
const shared = new WeakMap();
function release(pass) {
    const it = shared.get(pass._renderer);
    if (!it) return;
    for (const texture of [...it.drawn, it.before]) texture.dispose(pass._renderer.gl);
    // It would come back as large as it was
    it.before.resize(1, 1);
    // A texture stays in memory for as long as it is attached to something
    for (const { _frameBuffer } of [it.sum, pass]) _frameBuffer.dispose(pass._renderer);
}
export class WebGLFullQuadPass {
    _addAlone(inputs, options) {
        const renderer = this._renderer, { gl } = renderer;
        const { x, y, ...piece } = options.scissor || { x: 0, y: 0, width: this._width, height: this._height };
        // A small picture gets pieces larger than itself, and a copy of one would take hundreds of megabytes
        const width = Math.min(piece.width, this._width - x), height = Math.min(piece.height, this._height - y);
        const params = this._outputParams;
        if (!shared.has(renderer)) shared.set(renderer, { drawn: [], before: new Texture2D({ type: constants.FLOAT }), sum: new WebGLFullQuadPass('sum', renderer, { shader: sumFragment }) });
        const { before, sum, drawn: ready } = shared.get(renderer);
        const drawn = Object.fromEntries(this._outputs.map((name, i) => [name, ready[i] ??= new Texture2D({ type: constants.HALF_FLOAT })]));
        this._prepareOutputs();
        const sums = this._outputTextures;
        if (options.clear) {
            gl.disable(gl.SCISSOR_TEST);
            gl.clearColor(0, 0, 0, 0);
            for (const name of this._outputs) {
                sum._frameBuffer.bind(renderer, [sums[name]]);
                gl.clear(gl.COLOR_BUFFER_BIT);
            }
        }
        if (width <= 0 || height <= 0) return true;
        this._outputTextures = drawn;
        this._outputParams = Object.fromEntries(this._outputs.map((name) => [name, { ...params[name], type: constants.HALF_FLOAT }]));
        try {
            if (!this.createPass(inputs, undefined, { scissor: { x, y, width, height } })) return false;
        }
        finally {
            this._outputTextures = sums;
            this._outputParams = params;
        }
        for (const key of ['_width', '_height', '_capacityWidth', '_capacityHeight', '_reserveCapacity']) sum[key] = this[key];
        // Never as wide as the widest and as high as the highest one: after a wide and a tall picture, that is a huge square
        const fits = before.width >= width && before.height >= height;
        before.ensureStorage(gl, fits ? before.width : width, fits ? before.height : height);
        for (const name of this._outputs) {
            sum._frameBuffer.bind(renderer, [sums[name]]);
            before.bind(gl, 0);
            gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, x, y, width, height);
            sum.setOutputParams({ color: params[name] });
            sum.createPass({ drawn: drawn[name], before, corner: [x, y] }, { color: sums[name] }, { scissor: { x, y, width, height } });
        }
        return true;
    }`],
      ['createPass(inputs, explicitOutputs, options = {}) {', `createPass(inputs, explicitOutputs, options = {}) {
        if (options.adds && !this._renderer.gl.getExtension('EXT_float_blend') && !this._renderer.gl.isContextLost()) return this._addAlone(inputs, options);`],
      ['dispose() {\n        const gl = this._renderer.gl;', `dispose() {
        const gl = this._renderer.gl;
        release(this);`],
      ['        this._targetOutputs.delete(target);\n', `        this._targetOutputs.delete(target);
        release(this);
`],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/WebGLRayTracePass\.js$/,
    why: 'The same: which passes add. And there the ray tracer has to smooth the light picture by itself. It could, but was told that it need not.',
    replace: [
      ['blend: !clear,', 'blend: !clear,\n            adds: true,'],
      ['OES_texture_float_linear: true,', "OES_texture_float_linear: !!this._renderer.gl.getExtension('OES_texture_float_linear'),"],
    ],
  },
  {
    file: /mutracer\/lib\/renderer\/textureData\.js$/,
    why: 'The same phones can not smooth between points with 32 bits for each colour. A texture that asks for it is black there.',
    replace: [
      ['export class Texture2D {', `const smooths = new WeakMap();
function canSmooth(gl) {
    if (!smooths.has(gl)) smooths.set(gl, !!gl.getExtension('OES_texture_float_linear'));
    return smooths.get(gl);
}
export class Texture2D {`],
      ['gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, this._options.minFilter || gl.NEAREST);\n        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, this._options.magFilter || gl.NEAREST);', `const hard = this._options.type === constants.FLOAT && !canSmooth(gl);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, hard ? gl.NEAREST : this._options.minFilter || gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, hard ? gl.NEAREST : this._options.magFilter || gl.NEAREST);`],
    ],
  },
  {
    file: /oidn-webgpu\/lib\/UNet\.js$/,
    why: 'The noise filter works tile by tile, and before each tile it waits for the next picture on the screen. In a tab that nobody looks at there is none, and then it waited for a timer that runs once a second, or once a minute. See src/core/shortly.ts.',
    replace: [
      [
        'const scheduleNextTile = (callback) => {',
        'const scheduleNextTile = (callback) => {\n            if (globalThis.document?.hidden && globalThis.shortly)\n                return void globalThis.shortly().then(callback);',
      ],
    ],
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

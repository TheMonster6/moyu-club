import * as T from 'three'

/** Reuse a frozen camera view without flattening the depth against which actors are tested. */
export function cacheOffice(renderer: T.WebGLRenderer) {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const debug = gl.getExtension('WEBGL_debug_renderer_info')
  const gpu = debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : ''
  let active = /swiftshader|llvmpipe|software rasterizer/i.test(gpu)
  let target: T.WebGLRenderTarget | null = null
  let dirty = true, observed = false, movedAt = -Infinity, rebuilds = 0
  renderer.info.autoReset = false
  const matrix = new T.Matrix4(), previous = new T.Matrix4(), size = new T.Vector2()
  const pass = new T.Scene(), screen = new T.Camera()
  const material = new T.ShaderMaterial({
    uniforms: { colorMap: {value:null}, depthMap: {value:null} },
    vertexShader: 'varying vec2 vUv; void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader: [
      'uniform sampler2D colorMap; uniform sampler2D depthMap; varying vec2 vUv;',
      'void main(){gl_FragDepth=texture2D(depthMap,vUv).r;gl_FragColor=texture2D(colorMap,vUv);',
      '#include <colorspace_fragment>',
      '}',
    ].join('\n'),
    depthTest:true, depthWrite:true, depthFunc:T.AlwaysDepth, blending:T.NoBlending,
  })
  const quad = new T.Mesh(new T.PlaneGeometry(2,2),material)
  quad.frustumCulled=false;pass.add(quad)
  return {
    get enabled(){return active},
    invalidate(){dirty=true},
    enable(){active=true},
    draw(scene:T.Scene,camera:T.Camera){
      renderer.info.reset()
      if(!active){renderer.render(scene,camera);return}
      camera.updateMatrixWorld()
      matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)
      if(observed&&!previous.equals(matrix)){movedAt=performance.now();dirty=true}
      previous.copy(matrix);observed=true
      // During an orbit or a pan the cache cannot be reused. Draw once, then rebuild after damping settles.
      if(performance.now()-movedAt<110){renderer.render(scene,camera);return}
      renderer.getDrawingBufferSize(size)
      if(!target){
        const colorSamples=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.SRGB8_ALPHA8,gl.SAMPLES) as Int32Array
        const depthSamples=gl.getInternalformatParameter(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,gl.SAMPLES) as Int32Array
        const samples=Math.max(0,...Array.from(colorSamples).filter(n=>n<=4&&depthSamples.includes(n)))
        target=new T.WebGLRenderTarget(size.x,size.y,{depthBuffer:true,stencilBuffer:false,samples,resolveDepthBuffer:true,resolveStencilBuffer:false})
        target.texture.colorSpace=T.SRGBColorSpace
        target.depthTexture=new T.DepthTexture(size.x,size.y,T.UnsignedIntType)
        material.uniforms.colorMap.value=target.texture;material.uniforms.depthMap.value=target.depthTexture
        renderer.domElement.dataset.staticCache='color-depth'
        renderer.domElement.dataset.cacheSamples=String(samples)
      } else if(target.width!==size.x||target.height!==size.y){target.setSize(size.x,size.y);dirty=true}
      const mask=camera.layers.mask
      if(dirty){
        camera.layers.set(0)
        renderer.setRenderTarget(target);renderer.render(scene,camera);renderer.setRenderTarget(null)
        dirty=false;renderer.domElement.dataset.cacheRebuilds=String(++rebuilds)
      }
      // Rasterize the same pixel depth as the original room, then fit moving meshes around it.
      renderer.render(pass,screen)
      renderer.autoClear=false;camera.layers.set(1)
      renderer.render(scene,camera)
      camera.layers.mask=mask;renderer.autoClear=true
    },
    dispose(){target?.dispose();material.dispose();quad.geometry.dispose()},
  }
}

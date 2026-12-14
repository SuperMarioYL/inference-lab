// Some managed browsers expose WebGL2RenderingContext but disable context
// creation. Probe once before mounting either renderer.
function supportsWebGl2() {
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return false
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return true
}
export const webGL = supportsWebGl2()

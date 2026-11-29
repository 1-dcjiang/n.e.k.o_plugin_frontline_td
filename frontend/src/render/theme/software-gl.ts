// Detects CPU software WebGL rasterizers (SwiftShader on headless Linux/Windows,
// Mesa llvmpipe/softpipe) so live interactive sessions can skip multi-pass
// postprocessing, 2048x2048 shadow maps, and high-instance meadow grass that
// otherwise starve the browser main thread on 4-vCPU CI runners.
// Capture mode (?capture=<preset>) callers must gate with !isCaptureMode()
// so deterministic screenshot baselines still exercise every render pass.
const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|software/i;

export function isSoftwareRenderer(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const param = info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER;
  return SOFTWARE_RENDERER.test(String(gl.getParameter(param)));
}

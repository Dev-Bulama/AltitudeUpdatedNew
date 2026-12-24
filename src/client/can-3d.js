/** False when 3D would be drawn by the processor, which makes a page stutter. */
export function can3d() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true }); if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext(); return !/swiftshader|llvmpipe|software|basic render/i.test(name);
  } catch { return false; }
}

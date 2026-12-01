import { useEffect, useRef, useState } from 'react'
import './liquid-wsi-scene.css'

type LiquidWsiSceneProps = {
  textureSrc: string
  paused: boolean
  reducedMotion: boolean
}

// A gently illuminated photograph of a real whole-slide specimen. The flat
// slide retains its native proportions and morphology throughout the animation.
const VERTEX = `
attribute vec2 a_position;
void main() { gl_Position = vec4(a_position, 0.0, 1.0); }
`

const FRAGMENT = `
precision highp float;
uniform vec2 u_resolution;
uniform vec2 u_viewport;
uniform vec2 u_textureSize;
uniform vec2 u_pointer;
uniform float u_time;
uniform float u_scroll;
uniform sampler2D u_tissue;

void main() {
  // Position a single photograph as a tissue landscape. Pixel-space dimensions
  // preserve its native aspect ratio on both portrait and landscape screens.
  vec2 screen = vec2(gl_FragCoord.x / u_resolution.x,
    1.0 - gl_FragCoord.y / u_resolution.y);
  float portrait = 1.0 - step(760.5, u_viewport.x);
  float photographWidth = mix(min(u_viewport.x * 1.12, u_viewport.y * 1.9),
    u_viewport.x * 2.0, portrait);
  // The photograph moves as one flat plane. Uniform scale and a tiny rotation
  // create a camera-like change in perspective, with no local tissue warping.
  float breath = 1.018 + sin(u_time * .23) * .018;
  vec2 photographSize = vec2(photographWidth,
    photographWidth * u_textureSize.y / u_textureSize.x) * breath;
  vec2 centre = u_viewport * mix(vec2(.56, .99), vec2(.65, .85), portrait);
  float movement = mix(1.0, .55, portrait);
  vec2 drift = (u_pointer * vec2(20.0, -16.0)
    + vec2(sin(u_time * .27) * 13.0, cos(u_time * .21) * 9.0)) * movement;
  drift.y += u_scroll * mix(46.0, 22.0, portrait);
  float angle = (sin(u_time * .16) * .008 + u_pointer.x * .004) * movement;
  mat2 rotation = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
  vec2 uv = rotation * (screen * u_viewport - centre - drift) / photographSize + .5;
  if (min(uv.x, uv.y) < 0.0 || max(uv.x, uv.y) > 1.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  vec3 colour = texture2D(u_tissue, uv).rgb;
  // Let the bright, nearly neutral scanner glass dissolve into the page.
  // The original pink/purple tissue pixels retain their own RGB values.
  float brightest = max(colour.r, max(colour.g, colour.b));
  float darkest = min(colour.r, min(colour.g, colour.b));
  float neutralGlass = (1.0 - smoothstep(.012, .07, brightest - darkest))
    * smoothstep(.84, .94, darkest);
  float alpha = (1.0 - neutralGlass) * smoothstep(0.0, .05, uv.y);
  // A broad, low-contrast moving reflection adds optical depth without
  // recolouring, exaggerating or reshaping the original H&E tissue.
  float light = pow(.5 + .5 * sin(screen.x * 4.2 + screen.y * 1.8
    - u_time * .32 + u_pointer.x * .15), 10.0) * .065;
  colour = mix(colour, vec3(1.0), light);
  gl_FragColor = vec4(colour, alpha);
}
`

export function LiquidWsiScene({ textureSrc, paused, reducedMotion }: LiquidWsiSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const hostRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef({ paused, reducedMotion })
  const redrawRef = useRef<(() => void) | null>(null)
  const visibilityRef = useRef(false)
  const rendererVisibilityRef = useRef<((visible: boolean) => void) | null>(null)
  const [renderer, setRenderer] = useState<'image' | 'webgl'>('image')
  const [sceneVisible, setSceneVisible] = useState(false)

  useEffect(() => {
    stateRef.current = { paused, reducedMotion }
    redrawRef.current?.()
  }, [paused, reducedMotion])

  // Visibility belongs to the photograph, not its renderer: browsers without
  // WebGL must stop the CSS fallback when the tab or hero is out of view too.
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const isOnscreen = () => {
      const bounds = host.getBoundingClientRect()
      return bounds.bottom >= -80 && bounds.top <= window.innerHeight + 80
    }
    let inViewport = isOnscreen()
    const syncVisibility = () => {
      const visible = inViewport && !document.hidden
      visibilityRef.current = visible
      setSceneVisible(visible)
      rendererVisibilityRef.current?.(visible)
    }
    const intersection = new IntersectionObserver(entries => {
      inViewport = entries[0]?.isIntersecting ?? false
      syncVisibility()
    }, { rootMargin: '80px' })
    const handleVisibility = () => {
      // Recheck geometry on return: a hidden-tab observer callback can lag
      // behind restored scroll position and otherwise leave the scene stopped.
      inViewport = isOnscreen()
      syncVisibility()
    }
    intersection.observe(host)
    document.addEventListener('visibilitychange', handleVisibility)
    syncVisibility()
    return () => {
      intersection.disconnect()
      document.removeEventListener('visibilitychange', handleVisibility)
      visibilityRef.current = false
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const host = hostRef.current
    if (!canvas || !host) return
    setRenderer('image')
    let disposed = false
    let frame = 0
    let textureLoaded = false
    let presented = false
    let lost = false
    let lastFrame = 0
    let elapsed = 4.0
    let previousTick = 0
    let size = { width: 1, height: 1 }
    const pointer = { x: 0, y: 0, targetX: 0, targetY: 0 }
    const scroll = { value: 0, target: 0 }
    const gl = canvas.getContext('webgl', {
      alpha: true, antialias: false, depth: false, stencil: false,
      premultipliedAlpha: false, powerPreference: 'low-power',
    })
    if (!gl) return

    const shaders: WebGLShader[] = []
    let program: WebGLProgram | null = null
    let buffer: WebGLBuffer | null = null
    let texture: WebGLTexture | null = null
    const release = () => {
      if (buffer) gl.deleteBuffer(buffer)
      if (texture) gl.deleteTexture(texture)
      if (program) gl.deleteProgram(program)
      shaders.forEach(shader => gl.deleteShader(shader))
    }
    try {
      const compile = (type: number, source: string) => {
        const shader = gl.createShader(type)
        if (!shader) throw new Error('Shader allocation failed')
        shaders.push(shader)
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error('Shader compilation failed')
        return shader
      }
      program = gl.createProgram()
      if (!program) throw new Error('Program allocation failed')
      gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX))
      gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT))
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('Program linking failed')
      gl.useProgram(program)
      buffer = gl.createBuffer()
      texture = gl.createTexture()
      if (!buffer || !texture) throw new Error('Scene allocation failed')
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]), gl.STATIC_DRAW)
      const position = gl.getAttribLocation(program, 'a_position')
      gl.enableVertexAttribArray(position)
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.uniform1i(gl.getUniformLocation(program, 'u_tissue'), 0)
    } catch {
      release()
      return
    }

    const uniforms = {
      resolution: gl.getUniformLocation(program, 'u_resolution'),
      viewport: gl.getUniformLocation(program, 'u_viewport'),
      textureSize: gl.getUniformLocation(program, 'u_textureSize'),
      pointer: gl.getUniformLocation(program, 'u_pointer'),
      time: gl.getUniformLocation(program, 'u_time'),
      scroll: gl.getUniformLocation(program, 'u_scroll'),
    }

    const draw = (now: number) => {
      frame = 0
      if (disposed || lost || !textureLoaded || !visibilityRef.current) return
      const moving = !stateRef.current.paused && !stateRef.current.reducedMotion
      if (moving && now - lastFrame < 1000 / 30) {
        frame = requestAnimationFrame(draw)
        return
      }
      if (moving && previousTick) elapsed += Math.min((now - previousTick) / 1000, .08)
      previousTick = moving ? now : 0
      lastFrame = now
      // Smooth follow keeps pointer and scroll motion soft instead
      // of attaching the photograph directly to every input event.
      if (moving) {
        pointer.x += (pointer.targetX - pointer.x) * .075
        pointer.y += (pointer.targetY - pointer.y) * .075
        scroll.value += (scroll.target - scroll.value) * .065
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(uniforms.resolution, canvas.width, canvas.height)
      gl.uniform2f(uniforms.viewport, size.width, size.height)
      gl.uniform2f(uniforms.pointer, stateRef.current.reducedMotion ? 0 : pointer.x, stateRef.current.reducedMotion ? 0 : pointer.y)
      gl.uniform1f(uniforms.time, elapsed)
      gl.uniform1f(uniforms.scroll, stateRef.current.reducedMotion ? 0 : scroll.value)
      gl.drawArrays(gl.TRIANGLES, 0, 6)
      if (!presented) {
        presented = true
        setRenderer('webgl')
      }
      if (moving) frame = requestAnimationFrame(draw)
    }

    const requestDraw = () => {
      if (disposed || lost || frame) return
      previousTick = 0
      frame = requestAnimationFrame(draw)
    }
    redrawRef.current = requestDraw
    rendererVisibilityRef.current = visible => {
      // Always clear a pending request before resuming. A suspended tab may
      // retain an old request id even though no frame has been delivered yet.
      cancelAnimationFrame(frame)
      frame = 0
      previousTick = 0
      if (visible) requestDraw()
    }

    const resize = () => {
      const bounds = host.getBoundingClientRect()
      if (bounds.width < 1 || bounds.height < 1) return
      size = { width: bounds.width, height: bounds.height }
      // The inexpensive photograph shader can retain fine tissue texture while
      // limiting raster work on very large and Retina displays.
      const scale = Math.min(window.devicePixelRatio || 1, 1.5, 1600 / size.width,
        1400 / size.height, Math.sqrt(1500000 / (size.width * size.height)))
      canvas.width = Math.max(1, Math.round(size.width * scale))
      canvas.height = Math.max(1, Math.round(size.height * scale))
      requestDraw()
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(host)
    resize()

    const handlePointer = (event: PointerEvent) => {
      if (stateRef.current.paused || stateRef.current.reducedMotion || event.pointerType === 'touch') return
      const bounds = host.getBoundingClientRect()
      pointer.targetX = Math.max(-1, Math.min(1, ((event.clientX - bounds.left) / size.width - .5) * 2))
      pointer.targetY = Math.max(-1, Math.min(1, ((event.clientY - bounds.top) / size.height - .5) * -2))
    }
    const handlePointerExit = (event: PointerEvent) => {
      if (event.relatedTarget !== null) return
      pointer.targetX = 0
      pointer.targetY = 0
    }
    const handleScroll = () => {
      if (stateRef.current.paused || stateRef.current.reducedMotion) return
      scroll.target = Math.max(0, Math.min(1, -host.getBoundingClientRect().top / size.height))
    }
    const handleContextLoss = (event: Event) => {
      event.preventDefault()
      lost = true
      cancelAnimationFrame(frame)
      frame = 0
      setRenderer('image')
    }
    // A lost context intentionally stays on the image fallback until remount;
    // old GL handles must never be reused after restoration.
    canvas.addEventListener('webglcontextlost', handleContextLoss)
    window.addEventListener('pointermove', handlePointer, { passive: true })
    window.addEventListener('pointerout', handlePointerExit, { passive: true })
    window.addEventListener('scroll', handleScroll, { passive: true })

    const source = new Image()
    source.decoding = 'async'
    source.onload = () => {
      if (disposed || lost) return
      try {
        gl.bindTexture(gl.TEXTURE_2D, texture)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source)
        gl.uniform2f(uniforms.textureSize, source.naturalWidth, source.naturalHeight)
        textureLoaded = true
        requestDraw()
      } catch { setRenderer('image') }
    }
    source.onerror = () => { if (!disposed) setRenderer('image') }
    source.src = textureSrc

    return () => {
      disposed = true
      redrawRef.current = null
      rendererVisibilityRef.current = null
      source.onload = null
      source.onerror = null
      cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      window.removeEventListener('pointermove', handlePointer)
      window.removeEventListener('pointerout', handlePointerExit)
      window.removeEventListener('scroll', handleScroll)
      canvas.removeEventListener('webglcontextlost', handleContextLoss)
      release()
    }
  }, [textureSrc])

  return (
    <div ref={hostRef} className="liquid-wsi-scene" data-renderer={renderer} data-motion={!paused && !reducedMotion && sceneVisible ? 'playing' : 'paused'} aria-hidden="true">
      <img className="liquid-wsi-fallback" src={textureSrc} alt="" decoding="async" fetchPriority="high" draggable={false} />
      <canvas ref={canvasRef} className="liquid-wsi-canvas" />
    </div>
  )
}

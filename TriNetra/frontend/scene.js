let activeCleanup = null;

const vertexSource = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;

const fragmentSource = `
precision mediump float;
varying vec2 v_uv;
uniform vec2 u_resolution;
uniform vec2 u_pointer;
uniform vec3 u_accent;
uniform float u_time;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 uv = v_uv;
  float horizon = 0.56 + u_pointer.y * 0.015;
  float depth = max(0.025, horizon - uv.y);
  float floorMask = 1.0 - smoothstep(horizon - 0.025, horizon + 0.035, uv.y);
  float worldX = (uv.x - 0.5 + u_pointer.x * 0.028) / depth;
  float worldZ = 1.0 / depth + u_time * 0.24;

  float gridX = 1.0 - smoothstep(0.012, 0.032, abs(fract(worldX * 0.18) - 0.5));
  float gridZ = 1.0 - smoothstep(0.012, 0.032, abs(fract(worldZ * 0.15) - 0.5));
  float grid = max(gridX * 0.22, gridZ * 0.18) * floorMask;
  float railA = 1.0 - smoothstep(0.007, 0.026, abs(abs(worldX) - 0.52));
  float railB = 1.0 - smoothstep(0.007, 0.026, abs(abs(worldX) - 0.76));
  float rails = max(railA, railB) * floorMask;

  vec3 color = vec3(0.012, 0.032, 0.055);
  float aurora = exp(-length((uv - vec2(0.73 + u_pointer.x * 0.02, 0.66)) * vec2(u_resolution.x / u_resolution.y, 1.0)) * 3.2);
  color += vec3(0.018, 0.13, 0.16) * aurora;
  color += u_accent * grid * 0.55;
  color += u_accent * rails * (0.26 + 0.12 * sin(u_time * 1.5));

  float alpha = 0.48 + floorMask * 0.12;
  for (int i = 0; i < 4; i++) {
    float index = float(i);
    float nodeDepth = 1.65 + index * 0.92;
    float nodeY = horizon - 1.0 / nodeDepth + u_pointer.y * 0.012;
    float nodeX = 0.5 + sin(index * 0.82) * (0.018 + index * 0.012) + u_pointer.x * 0.015;
    float distanceToNode = length((uv - vec2(nodeX, nodeY)) * vec2(u_resolution.x / u_resolution.y, 1.0));
    float halo = exp(-distanceToNode * 64.0) * 0.34;
    float core = 1.0 - smoothstep(0.004, 0.011, distanceToNode);
    color += u_accent * (halo + core * 0.72);
    alpha = max(alpha, min(0.82, halo + core * 0.48));
  }

  for (int i = 0; i < 18; i++) {
    float seed = float(i);
    float x = hash(vec2(seed, 1.7));
    float speed = 0.018 + hash(vec2(seed, 5.2)) * 0.035;
    float y = fract(hash(vec2(seed, 9.1)) + u_time * speed);
    float radius = 0.0015 + hash(vec2(seed, 3.4)) * 0.002;
    float particle = 1.0 - smoothstep(radius, radius * 2.8, length((uv - vec2(x, y)) * vec2(u_resolution.x / u_resolution.y, 1.0)));
    color += u_accent * particle * 0.55;
    alpha = max(alpha, particle * 0.45);
  }

  gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.84));
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function mountWebGl(canvas, scene) {
  let gl;
  try {
    gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "low-power" })
      || canvas.getContext("experimental-webgl", { alpha: true, antialias: false });
  } catch {
    return null;
  }
  if (!gl || typeof ResizeObserver === "undefined" || typeof IntersectionObserver === "undefined") return null;

  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vertex || !fragment) {
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return null;
  }

  const buffer = gl.createBuffer();
  if (!buffer) {
    gl.deleteProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return null;
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const position = gl.getAttribLocation(program, "a_position");
  const time = gl.getUniformLocation(program, "u_time");
  const resolution = gl.getUniformLocation(program, "u_resolution");
  const pointer = gl.getUniformLocation(program, "u_pointer");
  const accent = gl.getUniformLocation(program, "u_accent");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const colors = {
    rail: [0.24, 0.65, 1.0],
    passenger: [0.17, 0.91, 0.72],
    staff: [0.28, 0.67, 1.0],
    admin: [0.67, 0.55, 1.0],
  };
  let frame = 0;
  let visible = true;
  let stopped = false;
  let width = 0;
  let height = 0;
  let targetX = 0;
  let targetY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let mode = "rail";
  let startTime = performance.now();
  let lastFrame = 0;
  const roleButtons = scene.closest(".login-layout")?.querySelectorAll("[data-action='demo-login']") || [];

  function resize() {
    const bounds = scene.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.15) * 0.72;
    width = Math.max(1, Math.round(bounds.width * ratio));
    height = Math.max(1, Math.round(bounds.height * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    }
    if (reducedMotion) draw(performance.now());
  }

  function draw(now) {
    if (stopped || !visible) return;
    if (!reducedMotion && now - lastFrame < 1000 / 30) {
      frame = requestAnimationFrame(draw);
      return;
    }
    lastFrame = now;
    pointerX += (targetX - pointerX) * 0.08;
    pointerY += (targetY - pointerY) * 0.08;
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.uniform1f(time, reducedMotion ? 0 : (now - startTime) / 1000);
    gl.uniform2f(resolution, width, height);
    gl.uniform2f(pointer, pointerX, pointerY);
    gl.uniform3fv(accent, colors[mode] || colors.rail);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!reducedMotion) frame = requestAnimationFrame(draw);
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(scene);
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (visible && !reducedMotion) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    } else {
      cancelAnimationFrame(frame);
    }
  });
  intersectionObserver.observe(scene);

  function onPointerMove(event) {
    const bounds = scene.getBoundingClientRect();
    targetX = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2;
    targetY = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2;
    if (reducedMotion) draw(performance.now());
  }
  function onPointerLeave() {
    targetX = 0;
    targetY = 0;
  }
  function onRoleEnter(event) {
    const username = event.currentTarget.dataset.username;
    mode = username === "staff" ? "staff" : username === "admin" ? "admin" : "passenger";
    if (reducedMotion) draw(performance.now());
  }
  function onRoleLeave() {
    mode = "rail";
    if (reducedMotion) draw(performance.now());
  }
  function onVisibilityChange() {
    visible = document.visibilityState === "visible";
    if (visible && !reducedMotion) frame = requestAnimationFrame(draw);
    else cancelAnimationFrame(frame);
  }
  function onContextLost(event) {
    event.preventDefault();
    canvas.dataset.renderer = "fallback";
    canvas.hidden = true;
    stopped = true;
    cancelAnimationFrame(frame);
  }

  scene.addEventListener("pointermove", onPointerMove);
  scene.addEventListener("pointerleave", onPointerLeave);
  roleButtons.forEach((button) => {
    button.addEventListener("pointerenter", onRoleEnter);
    button.addEventListener("pointerleave", onRoleLeave);
    button.addEventListener("focus", onRoleEnter);
    button.addEventListener("blur", onRoleLeave);
  });
  document.addEventListener("visibilitychange", onVisibilityChange);
  canvas.addEventListener("webglcontextlost", onContextLost, false);
  canvas.dataset.renderer = "webgl";
  canvas.hidden = false;
  resize();
  if (!reducedMotion) frame = requestAnimationFrame(draw);

  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
    resizeObserver.disconnect();
    intersectionObserver.disconnect();
    scene.removeEventListener("pointermove", onPointerMove);
    scene.removeEventListener("pointerleave", onPointerLeave);
    roleButtons.forEach((button) => {
      button.removeEventListener("pointerenter", onRoleEnter);
      button.removeEventListener("pointerleave", onRoleLeave);
      button.removeEventListener("focus", onRoleEnter);
      button.removeEventListener("blur", onRoleLeave);
    });
    document.removeEventListener("visibilitychange", onVisibilityChange);
    canvas.removeEventListener("webglcontextlost", onContextLost);
    gl.deleteBuffer(buffer);
    gl.deleteProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
  };
}

export function mountRailScene(root) {
  if (activeCleanup) activeCleanup();
  activeCleanup = null;
  const canvas = root.querySelector(".rail-scene-canvas");
  const scene = root.querySelector(".login-visual");
  if (!canvas || !scene || scene.getBoundingClientRect().width === 0) return;
  const cleanup = mountWebGl(canvas, scene);
  if (cleanup) {
    activeCleanup = cleanup;
  } else {
    canvas.hidden = true;
    canvas.dataset.renderer = "fallback";
  }
}

export function unmountRailScene() {
  if (activeCleanup) activeCleanup();
  activeCleanup = null;
}

import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

(() => {
  const canvas = document.createElement('canvas');
  canvas.id = 'bg-canvas';
  document.body.prepend(canvas);

  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.z = 30;

  // Particle system
  const count = 200;
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const basePositions = new Float32Array(count * 3);
  const velocities = new Float32Array(count * 3);
  const sizes = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const x = (Math.random() - 0.5) * 60;
    const y = (Math.random() - 0.5) * 40;
    const z = (Math.random() - 0.5) * 20;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    basePositions[i * 3] = x;
    basePositions[i * 3 + 1] = y;
    basePositions[i * 3 + 2] = z;
    velocities[i * 3] = (Math.random() - 0.5) * 0.01;
    velocities[i * 3 + 1] = (Math.random() - 0.5) * 0.01;
    velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.005;
    sizes[i] = Math.random() * 0.5 + 0.2;
  }

  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: `
      attribute float size;
      uniform float uTime;
      varying float vBrightness;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = size * (200.0 / -mvPos.z);
        vBrightness = size;
      }
    `,
    fragmentShader: `
      varying float vBrightness;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        if (d > 0.5) discard;
        float glow = 1.0 - smoothstep(0.0, 0.5, d);
        glow = pow(glow, 1.5);
        vec3 color = mix(vec3(0.0, 1.0, 1.0), vec3(0.15, 1.0, 0.8), glow);
        gl_FragColor = vec4(color, glow * (0.15 + vBrightness * 0.5));
      }
    `,
  });

  const particles = new THREE.Points(geo, mat);
  scene.add(particles);

  // Lines connecting nearby particles
  const lineGeo = new THREE.BufferGeometry();
  const maxLines = count * 10;
  const linePositions = new Float32Array(maxLines * 6);
  const lineColors = new Float32Array(maxLines * 6);
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  lineGeo.setAttribute('color', new THREE.BufferAttribute(lineColors, 3));
  lineGeo.setDrawRange(0, 0);

  const lineMat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.3,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  scene.add(lines);

  // Mouse → world space
  const mouseNDC = new THREE.Vector2(0, 0);
  const mouseWorld = new THREE.Vector3(0, 0, 0);
  const raycaster = new THREE.Raycaster();
  const mousePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0); // z=0 plane
  const intersectPoint = new THREE.Vector3();

  document.addEventListener('mousemove', (e) => {
    mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const clock = new THREE.Clock();
  const mouseRadius = 8;
  const mouseStrength = 0.15;

  function animate() {
    requestAnimationFrame(animate);
    const t = clock.getElapsedTime();
    mat.uniforms.uTime.value = t;

    // Unproject mouse to world space on z=0 plane
    raycaster.setFromCamera(mouseNDC, camera);
    raycaster.ray.intersectPlane(mousePlane, intersectPoint);
    mouseWorld.lerp(intersectPoint, 0.1);

    const pos = geo.attributes.position.array;
    const sz = geo.attributes.size.array;

    for (let i = 0; i < count; i++) {
      const ix = i * 3;
      const iy = ix + 1;
      const iz = ix + 2;

      // Base drift
      basePositions[ix] += velocities[ix];
      basePositions[iy] += velocities[iy];
      basePositions[iz] += velocities[iz];

      // Gentle wave
      const driftX = Math.sin(t * 0.3 + basePositions[iy] * 0.5) * 0.5;
      const driftY = Math.cos(t * 0.2 + basePositions[ix] * 0.5) * 0.3;

      // Wrap around
      if (basePositions[ix] > 30) basePositions[ix] = -30;
      if (basePositions[ix] < -30) basePositions[ix] = 30;
      if (basePositions[iy] > 20) basePositions[iy] = -20;
      if (basePositions[iy] < -20) basePositions[iy] = 20;

      // Mouse interaction — attract toward cursor
      const dx = mouseWorld.x - basePositions[ix];
      const dy = mouseWorld.y - basePositions[iy];
      const dist = Math.sqrt(dx * dx + dy * dy);
      let pushX = 0;
      let pushY = 0;

      if (dist < mouseRadius && dist > 0.01) {
        const force = (1 - dist / mouseRadius) * mouseStrength;
        pushX = (dx / dist) * force * mouseRadius;
        pushY = (dy / dist) * force * mouseRadius;
        // Make particle bigger when near mouse
        sz[i] = (Math.random() * 0.5 + 0.2) + (1 - dist / mouseRadius) * 0.8;
      } else {
        sz[i] = sizes[i];
      }

      pos[ix] = basePositions[ix] + driftX + pushX;
      pos[iy] = basePositions[iy] + driftY + pushY;
      pos[iz] = basePositions[iz];
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.size.needsUpdate = true;

    // Update connecting lines
    let lineIdx = 0;
    const threshold = 6;
    for (let i = 0; i < count && lineIdx < maxLines; i++) {
      for (let j = i + 1; j < count && lineIdx < maxLines; j++) {
        const dx = pos[i * 3] - pos[j * 3];
        const dy = pos[i * 3 + 1] - pos[j * 3 + 1];
        const dz = pos[i * 3 + 2] - pos[j * 3 + 2];
        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dist < threshold) {
          const alpha = 1 - dist / threshold;
          const idx = lineIdx * 6;
          linePositions[idx] = pos[i * 3];
          linePositions[idx + 1] = pos[i * 3 + 1];
          linePositions[idx + 2] = pos[i * 3 + 2];
          linePositions[idx + 3] = pos[j * 3];
          linePositions[idx + 4] = pos[j * 3 + 1];
          linePositions[idx + 5] = pos[j * 3 + 2];
          lineColors[idx] = 0;
          lineColors[idx + 1] = alpha * 0.8;
          lineColors[idx + 2] = alpha * 0.8;
          lineColors[idx + 3] = 0;
          lineColors[idx + 4] = alpha * 0.8;
          lineColors[idx + 5] = alpha * 0.8;
          lineIdx++;
        }
      }
    }
    lineGeo.attributes.position.needsUpdate = true;
    lineGeo.attributes.color.needsUpdate = true;
    lineGeo.setDrawRange(0, lineIdx * 2);

    renderer.render(scene, camera);
  }

  animate();
})();

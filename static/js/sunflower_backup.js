import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const canvas = document.querySelector("#sunflower-canvas");
const loading = document.querySelector("#loading");

const scene = new THREE.Scene();
scene.background = new THREE.Color("#9edcf5");

const camera = new THREE.PerspectiveCamera(
    38,
    window.innerWidth / window.innerHeight,
    0.1,
    100
);

camera.position.set(0, 0, 11);
camera.lookAt(0, 0, 0);

const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: "high-performance"
});

renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;

// Sunny lighting
scene.add(new THREE.HemisphereLight(0xffffff, 0x789b52, 2));

const sunlight = new THREE.DirectionalLight(0xfff2cc, 3);
sunlight.position.set(-5, 10, 8);
scene.add(sunlight);

const fillLight = new THREE.DirectionalLight(0xffffff, 1.2);
fillLight.position.set(5, 3, -5);
scene.add(fillLight);

// Flower group
const sunflowerGroup = new THREE.Group();
sunflowerGroup.position.y = -0.75;
scene.add(sunflowerGroup);

let sunflowerModel;
let particles;
let particleMaterial;
let targetPositions;
let startPositions;

let animationStart = null;
let revealStart = null;

const ASSEMBLY_DURATION = 6;
const PARTICLE_COUNT = 18000;

// Random number helper
function random(min, max) {
    return min + Math.random() * (max - min);
}

// Sample a random point on a triangle
function randomPointOnTriangle(a, b, c) {
    let u = Math.random();
    let v = Math.random();

    if (u + v > 1) {
        u = 1 - u;
        v = 1 - v;
    }

    return new THREE.Vector3()
        .addScaledVector(a, 1 - u - v)
        .addScaledVector(b, u)
        .addScaledVector(c, v);
}

// Extract points from the actual 3D model surface
function createSurfacePoints(model) {
    const triangles = [];
    let totalArea = 0;

    model.updateMatrixWorld(true);

    model.traverse((object) => {
        if (!object.isMesh) return;

        const geometry = object.geometry;
        const position = geometry.attributes.position;
        const index = geometry.index;

        const triangleCount = index
            ? index.count / 3
            : position.count / 3;

        for (let i = 0; i < triangleCount; i++) {
            const ia = index ? index.getX(i * 3) : i * 3;
            const ib = index ? index.getX(i * 3 + 1) : i * 3 + 1;
            const ic = index ? index.getX(i * 3 + 2) : i * 3 + 2;

            const a = new THREE.Vector3()
                .fromBufferAttribute(position, ia)
                .applyMatrix4(object.matrixWorld);

            const b = new THREE.Vector3()
                .fromBufferAttribute(position, ib)
                .applyMatrix4(object.matrixWorld);

            const c = new THREE.Vector3()
                .fromBufferAttribute(position, ic)
                .applyMatrix4(object.matrixWorld);

            const area = new THREE.Triangle(a, b, c).getArea();

            if (area <= 0) continue;

            totalArea += area;
            triangles.push({ a, b, c, area, cumulative: totalArea });
        }
    });

    if (!triangles.length) {
        throw new Error("No usable triangles found in sunflower model.");
    }

    const points = new Float32Array(PARTICLE_COUNT * 3);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
        const value = Math.random() * totalArea;

        let low = 0;
        let high = triangles.length - 1;

        while (low < high) {
            const mid = Math.floor((low + high) / 2);

            if (triangles[mid].cumulative < value) {
                low = mid + 1;
            } else {
                high = mid;
            }
        }

        const triangle = triangles[low];
        const point = randomPointOnTriangle(
            triangle.a,
            triangle.b,
            triangle.c
        );

        points[i * 3] = point.x;
        points[i * 3 + 1] = point.y;
        points[i * 3 + 2] = point.z;
    }

    return points;
}

// Build the particle animation
function createAssemblyAnimation(model) {
    targetPositions = createSurfacePoints(model);
    startPositions = new Float32Array(PARTICLE_COUNT * 3);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
        const angle = Math.random() * Math.PI * 2;
        const radius = random(3, 8);

        startPositions[i * 3] = Math.cos(angle) * radius;
        startPositions[i * 3 + 1] = random(-5, 5);
        startPositions[i * 3 + 2] = Math.sin(angle) * radius;
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(
            new Float32Array(startPositions),
            3
        )
    );

    particleMaterial = new THREE.PointsMaterial({
        color: 0xffd447,
        size: 0.025,
        transparent: true,
        opacity: 1,
        sizeAttenuation: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });

    particles = new THREE.Points(geometry, particleMaterial);
    sunflowerGroup.add(particles);

    animationStart = performance.now();
}

// Load original sunflower
const loader = new GLTFLoader();

loader.load(
    "/static/models/sunflower/sunflower.glb",

    (gltf) => {
        sunflowerModel = gltf.scene;

        const bounds = new THREE.Box3().setFromObject(sunflowerModel);
        const center = bounds.getCenter(new THREE.Vector3());
        const size = bounds.getSize(new THREE.Vector3());

        sunflowerModel.position.sub(center);

        const maxDimension = Math.max(size.x, size.y, size.z);
        const scale = 3.8 / maxDimension;

        sunflowerModel.scale.setScalar(scale);

        sunflowerGroup.add(sunflowerModel);

        // Keep the original model hidden during assembly
        sunflowerModel.visible = false;

        try {
            createAssemblyAnimation(sunflowerModel);
            loading.style.display = "none";
        } catch (error) {
            loading.textContent = "Particle animation could not start.";
            console.error(error);
            sunflowerModel.visible = true;
        }

        console.info("Sunflower loaded successfully.");
    },

    (event) => {
        if (event.total) {
            loading.textContent =
                `Loading sunflower ${Math.round(
                    event.loaded / event.total * 100
                )}%`;
        }
    },

    (error) => {
        loading.textContent = "Could not load sunflower model.";
        console.error("GLB loading error:", error);
    }
);

// Animation loop
function animate(now) {
    requestAnimationFrame(animate);

    if (particles && animationStart !== null) {
        const elapsed = (now - animationStart) / 1000;

        const progress = Math.min(
            elapsed / ASSEMBLY_DURATION,
            1
        );

        // Smooth assembly
        const eased = 1 - Math.pow(1 - progress, 3);

        const positions = particles.geometry.attributes.position.array;

        for (let i = 0; i < PARTICLE_COUNT * 3; i++) {
            positions[i] =
                startPositions[i] +
                (targetPositions[i] - startPositions[i]) * eased;
        }

        particles.geometry.attributes.position.needsUpdate = true;

        if (progress >= 1 && revealStart === null) {
            revealStart = now;
        }

        // Reveal solid flower after particle assembly
        if (revealStart !== null) {
            const revealProgress = Math.min(
                (now - revealStart) / 1200,
                1
            );

            particleMaterial.opacity = 1 - revealProgress;

            if (sunflowerModel) {
                sunflowerModel.visible = true;
            }

            if (revealProgress >= 1) {
                sunflowerGroup.remove(particles);
                particles.geometry.dispose();
                particleMaterial.dispose();
                particles = null;
            }
        }
    }

    // Gentle natural movement
    if (sunflowerModel) {
        const time = now * 0.001;

        sunflowerModel.rotation.z = Math.sin(time * 0.7) * 0.025;
        sunflowerModel.rotation.x = Math.sin(time * 0.5) * 0.012;
    }

    renderer.render(scene, camera);
}

requestAnimationFrame(animate);

// Responsive screen
window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();

    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});
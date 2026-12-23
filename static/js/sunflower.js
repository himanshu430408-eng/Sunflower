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

// Flower position: lower on the screen
const sunflowerGroup = new THREE.Group();
sunflowerGroup.position.y = -1.0;
scene.add(sunflowerGroup);

let sunflowerModel;
let particles;
let particleMaterial;
let targetPositions;
let startPositions;
let modelMaterials = [];

let animationStart = null;
let revealStart = null;

const ASSEMBLY_DURATION = 14;

const PARTICLE_COUNT = 100000;

// Cursor and finger interaction
let targetRotationX = 0;
let targetRotationY = 0;

function updatePointer(event) {
    const rect = canvas.getBoundingClientRect();

    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;

    targetRotationY = (x - 0.5) * 0.75;
    targetRotationX = (y - 0.5) * 0.45;
}

canvas.addEventListener("pointermove", updatePointer);

canvas.addEventListener("pointerdown", updatePointer);

canvas.addEventListener("pointerleave", () => {
    targetRotationX = 0;
    targetRotationY = 0;
});

canvas.addEventListener("pointercancel", () => {
    targetRotationX = 0;
    targetRotationY = 0;
});


// Random helper
function random(min, max) {
    return min + Math.random() * (max - min);
}

// Uniform random point on a triangle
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

// Sample actual sunflower surface in sunflowerGroup LOCAL coordinates

function createSurfacePoints(model) {
    sunflowerGroup.updateMatrixWorld(true);
    model.updateMatrixWorld(true);

    const worldToGroup = new THREE.Matrix4()
        .copy(sunflowerGroup.matrixWorld)
        .invert();

    const triangles = [];
    let totalArea = 0;

    model.traverse((object) => {
        if (!object.isMesh) return;

        const geometry = object.geometry;
        const position = geometry.attributes.position;
        const index = geometry.index;

        const meshToGroup = new THREE.Matrix4()
            .multiplyMatrices(worldToGroup, object.matrixWorld);

        const triangleCount = index
            ? index.count / 3
            : position.count / 3;

        for (let i = 0; i < triangleCount; i++) {
            const triangleStart = i * 3;

            const ia = index ? index.getX(triangleStart) : triangleStart;
            const ib = index ? index.getX(triangleStart + 1) : triangleStart + 1;
            const ic = index ? index.getX(triangleStart + 2) : triangleStart + 2;

            const a = new THREE.Vector3()
                .fromBufferAttribute(position, ia)
                .applyMatrix4(meshToGroup);

            const b = new THREE.Vector3()
                .fromBufferAttribute(position, ib)
                .applyMatrix4(meshToGroup);

            const c = new THREE.Vector3()
                .fromBufferAttribute(position, ic)
                .applyMatrix4(meshToGroup);

            const area = new THREE.Triangle(a, b, c).getArea();
            if (area <= 0) continue;

            let material = object.material;

            if (Array.isArray(material)) {
                const group = geometry.groups.find(
                    g => triangleStart >= g.start &&
                         triangleStart < g.start + g.count
                );

                material = material[group?.materialIndex ?? 0];
            }

            const sourceColor = material?.color;
            const hsl = {};

            if (sourceColor) {
                sourceColor.getHSL(hsl);
            }

            // Identify green materials; map all other surfaces to sunflower yellow.
            const isGreen = sourceColor &&
                hsl.h >= 0.18 &&
                hsl.h <= 0.48 &&
                hsl.s > 0.12;

            const particleColor = new THREE.Color(
                isGreen ? 0x55bd45 : 0xffd52e
            );

            totalArea += area;

            triangles.push({
                a, b, c,
                color: particleColor,
                cumulative: totalArea
            });
        }
    });

    if (!triangles.length) {
        throw new Error("No usable sunflower geometry found.");
    }

    const points = new Float32Array(PARTICLE_COUNT * 3);
    const colors = new Float32Array(PARTICLE_COUNT * 3);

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

        colors[i * 3] = triangle.color.r;
        colors[i * 3 + 1] = triangle.color.g;
        colors[i * 3 + 2] = triangle.color.b;
    }

    return { positions: points, colors };
}

// Create dense particle assembly

function createAssemblyAnimation(model) {
    const sampled = createSurfacePoints(model);

    targetPositions = sampled.positions;
    startPositions = new Float32Array(PARTICLE_COUNT * 3);

    for (let i = 0; i < PARTICLE_COUNT; i++) {
        startPositions[i * 3] = random(-7, 7);
        startPositions[i * 3 + 1] = random(-5, 6);
        startPositions[i * 3 + 2] = random(-5, 5);
    }

    const geometry = new THREE.BufferGeometry();

    geometry.setAttribute(
        "position",
        new THREE.BufferAttribute(
            new Float32Array(startPositions), 3
        )
    );

    geometry.setAttribute(
        "color",
        new THREE.BufferAttribute(sampled.colors, 3)
    );

    particleMaterial = new THREE.PointsMaterial({
        vertexColors: true,
        size: 0.028,
        transparent: true,
        opacity: 1,
        sizeAttenuation: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending
    });

    particles = new THREE.Points(geometry, particleMaterial);
    sunflowerGroup.add(particles);

    animationStart = performance.now();

    console.info(`Created ${PARTICLE_COUNT} yellow and green sunflower particles.`);
}

// Prepare solid model for smooth reveal
function prepareModelMaterials(model) {
    model.traverse((object) => {
        if (!object.isMesh || !object.material) return;

        if (Array.isArray(object.material)) {
            object.material = object.material.map((material) => {
                const clone = material.clone();
                clone.transparent = true;
                clone.opacity = 0;
                modelMaterials.push(clone);
                return clone;
            });
        } else {
            const clone = object.material.clone();
            clone.transparent = true;
            clone.opacity = 0;
            object.material = clone;
            modelMaterials.push(clone);
        }
    });
}

// Load original sunflower
const loader = new GLTFLoader();

loader.load(
    "https://github.com/himanshu430408-eng/Sunflower/releases/download/v1.0.0/sunflower.glb",

    (gltf) => {
        sunflowerModel = gltf.scene;

        // Center and normalize the original model
        const bounds = new THREE.Box3().setFromObject(sunflowerModel);
        const center = bounds.getCenter(new THREE.Vector3());
        const size = bounds.getSize(new THREE.Vector3());

        sunflowerModel.position.sub(center);

        const maxDimension = Math.max(size.x, size.y, size.z);
        const scale = 3.8 / maxDimension;

        sunflowerModel.scale.setScalar(scale);

        sunflowerGroup.add(sunflowerModel);

        prepareModelMaterials(sunflowerModel);

        // Hide solid model until particles finish assembling
        sunflowerModel.visible = false;

        try {
            createAssemblyAnimation(sunflowerModel);
            loading.style.display = "none";
        } catch (error) {
            loading.textContent = "Particle animation could not start.";
            console.error(error);
            sunflowerModel.visible = true;
        }

        console.info("Sunflower loaded successfully.", {
            particleCount: PARTICLE_COUNT,
            modelSize: size
        });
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

// Main animation
function animate(now) {
    requestAnimationFrame(animate);

    if (particles && animationStart !== null) {
        const elapsed = (now - animationStart) / 1000;

        const progress = Math.min(
            elapsed / ASSEMBLY_DURATION,
            1
        );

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
            sunflowerModel.visible = true;
        }

        // Crossfade particles into the original 3D model
        if (revealStart !== null) {
            const revealProgress = Math.min(
                (now - revealStart) / 1500,
                1
            );

            particleMaterial.opacity = 1 - revealProgress;

            for (const material of modelMaterials) {
                material.opacity = revealProgress;
            }

            if (revealProgress >= 1) {
                sunflowerGroup.remove(particles);
                particles.geometry.dispose();
                particleMaterial.dispose();
                particles = null;
            }
        }
    }

    // Gentle natural movement after assembly
    if (sunflowerModel && revealStart !== null) {
        sunflowerGroup.rotation.z =
            Math.sin(now * 0.0007) * 0.012;
    }

    // Smooth cursor and finger controlled rotation
    sunflowerGroup.rotation.x +=
        (targetRotationX - sunflowerGroup.rotation.x) * 0.045;

    sunflowerGroup.rotation.y +=
        (targetRotationY - sunflowerGroup.rotation.y) * 0.045;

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

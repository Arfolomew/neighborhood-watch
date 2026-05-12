// Propaganda post-processing shader — Soviet poster aesthetic
// Maps 3D scene to red/black/cream palette with posterization, grain, and vignette

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const PropagandaShader = {
    uniforms: {
        tDiffuse: { value: null },
        time: { value: 0 },
        intensity: { value: 1.0 },         // 0 = normal, 1 = full propaganda
        posterizeLevels: { value: 6.0 },    // color quantization
        grainAmount: { value: 0.08 },       // film grain
        vignetteStrength: { value: 0.4 },   // edge darkening
    },
    vertexShader: `
        varying vec2 vUv;
        void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
    `,
    fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform float time;
        uniform float intensity;
        uniform float posterizeLevels;
        uniform float grainAmount;
        uniform float vignetteStrength;
        varying vec2 vUv;

        // Propaganda palette
        const vec3 CREAM = vec3(0.965, 0.945, 0.890);    // #F6F1E3
        const vec3 RED = vec3(0.78, 0.18, 0.12);          // #C72E1E
        const vec3 DARK_RED = vec3(0.55, 0.12, 0.08);     // #8C1F14
        const vec3 BLACK = vec3(0.08, 0.06, 0.05);        // #14100D
        const vec3 TAN = vec3(0.82, 0.72, 0.58);          // #D1B894

        // Hash for grain
        float hash(vec2 p) {
            vec3 p3 = fract(vec3(p.xyx) * 0.1031);
            p3 += dot(p3, p3.yzx + 33.33);
            return fract((p3.x + p3.y) * p3.z);
        }

        // Map scene color to propaganda palette
        vec3 mapToPalette(vec3 color) {
            // Boost input to counteract ACES tone mapping compression
            color = pow(color, vec3(0.7)) * 1.3;

            float lum = dot(color, vec3(0.299, 0.587, 0.114));

            // Detect hue
            float warmth = (color.r - color.b) * 0.5 + 0.5;
            float greenness = color.g - max(color.r, color.b);
            float blueness = color.b - max(color.r, color.g);

            // Posterize luminance
            float plum = floor(lum * posterizeLevels + 0.5) / posterizeLevels;

            // Map to palette — wider bands so scene isn't crushed
            vec3 result;
            if (plum < 0.08) {
                result = BLACK;
            } else if (plum < 0.2) {
                result = mix(BLACK, DARK_RED, (plum - 0.08) / 0.12);
            } else if (plum < 0.4) {
                result = mix(DARK_RED, RED, (plum - 0.2) / 0.2);
            } else if (plum < 0.6) {
                result = mix(RED, TAN, (plum - 0.4) / 0.2);
            } else if (plum < 0.8) {
                result = mix(TAN, CREAM, (plum - 0.6) / 0.2);
            } else {
                result = CREAM;
            }

            // Green areas (grass, trees) → dark red/black tones
            if (greenness > 0.05) {
                result = mix(result, mix(DARK_RED, BLACK, 0.4), smoothstep(0.05, 0.2, greenness) * 0.7);
            }

            // Sky (blue-ish, bright) → cream
            if (blueness > 0.0 && lum > 0.3) {
                result = mix(result, CREAM, smoothstep(0.0, 0.15, blueness) * 0.8);
            }

            return result;
        }

        void main() {
            vec4 texel = texture2D(tDiffuse, vUv);

            // DEBUG: pure passthrough — if this is black, the composer is broken
            // If this shows the scene normally, the shader math is the problem
            gl_FragColor = texel;
        }
    `
};

export class PropagandaEffect {
    constructor(renderer, scene, camera) {
        this.renderer = renderer;
        this.scene = scene;
        this.camera = camera;

        const renderTarget = new THREE.WebGLRenderTarget(
            window.innerWidth, window.innerHeight,
            { type: THREE.HalfFloatType }
        );

        this.composer = new EffectComposer(renderer, renderTarget);

        const renderPass = new RenderPass(scene, camera);
        renderPass.clear = true;
        this.composer.addPass(renderPass);

        this.shaderPass = new ShaderPass(PropagandaShader);
        this.composer.addPass(this.shaderPass);

        this.enabled = true;
        console.log('Propaganda effect initialized', this.composer.passes.length, 'passes');
    }

    setSize(width, height) {
        this.composer.setSize(width, height);
    }

    update(deltaTime) {
        this.shaderPass.uniforms.time.value += deltaTime;
    }

    render() {
        if (this.enabled) {
            this.composer.render();
        } else {
            this.renderer.render(this.scene, this.camera);
        }
    }

    setIntensity(value) {
        this.shaderPass.uniforms.intensity.value = value;
    }
}

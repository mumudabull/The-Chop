"use client";

// File: apps/web/src/components/art/snibbu-stage.tsx
// Purpose: the 3D Snibbu from snibbu.fun on The Chop's Board hero (snibbu.fun pass of 2026-12-16). A three.js
// scene renders public/models/snibbu.glb on a transparent canvas over a soft gold floor glow: Snibbu idles
// with a slow sway and bob, turns toward the pointer, and hops when clicked. three.js is imported only in the
// browser after mount, so it never reaches the server render or the first paint. The scene pauses while the
// stage is off screen or the tab is hidden, caps the pixel ratio, renders a single still frame for people who
// ask for reduced motion, and frees every GPU resource on unmount. If WebGL is unavailable or the model fails
// to load, the fallback (the 2D Snibbu art) shows instead. Decorative: the page heading carries the meaning.

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Material, Mesh, Object3D, Texture } from "three";
import { joinClassNames } from "@/lib/class-names";

export interface SnibbuStageProps {
  /** Shown when WebGL is unavailable or the model cannot load. */
  readonly fallback: ReactNode;
  readonly className?: string;
}

type StageStatus = "loading" | "ready" | "failed";

const MODEL_PATH = `${process.env.NEXT_PUBLIC_CHOP_WEB_BASE_PATH ?? ""}/models/snibbu.glb`;
const MAX_PIXEL_RATIO = 1.75;
/** The model's front faces +X; this turn points it at the camera, as on snibbu.fun. */
const FACE_CAMERA_YAW = -Math.PI / 2;

function isMesh(object: Object3D): object is Mesh {
  return (object as Partial<Mesh>).isMesh === true;
}

function isTexture(value: unknown): value is Texture {
  return (
    typeof value === "object" && value !== null && (value as Partial<Texture>).isTexture === true
  );
}

/** Frees a mesh's geometry, its materials and every texture those materials hold. */
function disposeMesh(mesh: Mesh): void {
  mesh.geometry.dispose();
  const materials: readonly Material[] = Array.isArray(mesh.material)
    ? mesh.material
    : [mesh.material];
  for (const material of materials) {
    for (const value of Object.values(material as unknown as Record<string, unknown>)) {
      if (isTexture(value)) {
        value.dispose();
      }
    }
    material.dispose();
  }
}

function supportsWebGl(): boolean {
  try {
    const probe = document.createElement("canvas");
    return probe.getContext("webgl2") !== null || probe.getContext("webgl") !== null;
  } catch {
    return false;
  }
}

export function SnibbuStage({ fallback, className }: SnibbuStageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<StageStatus>("loading");

  useEffect(() => {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    // The flag lives on an object, read through a function, so each check after an await sees its current value.
    const lifecycle = { isDisposed: false };
    const isStopped = (): boolean => lifecycle.isDisposed;
    let cleanUpScene: (() => void) | null = null;

    async function startScene(host: HTMLDivElement): Promise<void> {
      if (!supportsWebGl()) {
        throw new Error("WebGL is unavailable");
      }
      const THREE = await import("three");
      const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
      const { RoomEnvironment } =
        await import("three/examples/jsm/environments/RoomEnvironment.js");
      if (isStopped()) {
        return;
      }

      const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "low-power",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.domElement.setAttribute("aria-hidden", "true");
      renderer.domElement.className = "block size-full";
      host.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const environmentGenerator = new THREE.PMREMGenerator(renderer);
      const environmentTexture = environmentGenerator.fromScene(
        new RoomEnvironment(),
        0.04,
      ).texture;
      scene.environment = environmentTexture;

      const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
      camera.position.set(0, 0.55, 6.2);
      camera.lookAt(0, 0.35, 0);

      const keyLight = new THREE.DirectionalLight(0xfff2d0, 2.4);
      keyLight.position.set(-3, 4, 5);
      const rimLight = new THREE.DirectionalLight(0xffc94a, 2.2);
      rimLight.position.set(3, 2.5, -4);
      scene.add(keyLight, rimLight, new THREE.AmbientLight(0xffffff, 0.35));

      const pivot = new THREE.Group();
      scene.add(pivot);

      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(MODEL_PATH);
      if (isStopped()) {
        renderer.dispose();
        environmentTexture.dispose();
        environmentGenerator.dispose();
        return;
      }
      const model = gltf.scene;
      // Normalise to 2 units tall, centred, feet on the floor.
      const bounds = new THREE.Box3().setFromObject(model);
      const size = bounds.getSize(new THREE.Vector3());
      const centre = bounds.getCenter(new THREE.Vector3());
      const scale = 2 / Math.max(size.x, size.y, size.z);
      model.scale.setScalar(scale);
      model.position.set(-centre.x * scale, -bounds.min.y * scale - 0.55, -centre.z * scale);
      model.rotation.y = FACE_CAMERA_YAW;
      pivot.add(model);

      // Pointer: Snibbu turns a little toward it. Clicks make him hop.
      const pointer = { x: 0, y: 0 };
      let hopStartedAt = -Infinity;
      const handlePointerMove = (event: PointerEvent): void => {
        const rect = host.getBoundingClientRect();
        pointer.x = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
        pointer.y = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
      };
      const handlePointerDown = (): void => {
        hopStartedAt = performance.now();
      };
      window.addEventListener("pointermove", handlePointerMove, { passive: true });
      host.addEventListener("pointerdown", handlePointerDown);

      const resize = (): void => {
        const { width, height } = host.getBoundingClientRect();
        if (width === 0 || height === 0) {
          return;
        }
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      };
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);
      resize();

      const timer = new THREE.Timer();
      let isVisible = true;
      let frameRequest = 0;
      const renderFrame = (): void => {
        timer.update();
        const elapsed = timer.getElapsed();
        const sway = prefersReducedMotion ? 0 : Math.sin(elapsed * 0.9) * 0.16;
        const targetYaw = sway + pointer.x * 0.45;
        const targetPitch = pointer.y * 0.08;
        pivot.rotation.y += (targetYaw - pivot.rotation.y) * 0.06;
        pivot.rotation.x += (targetPitch - pivot.rotation.x) * 0.06;
        const hopProgress = (performance.now() - hopStartedAt) / 650;
        const hop =
          hopProgress >= 0 && hopProgress < 1 ? Math.sin(hopProgress * Math.PI) * 0.45 : 0;
        const bob = prefersReducedMotion ? 0 : Math.sin(elapsed * 1.8) * 0.035;
        pivot.position.y = bob + hop;
        const squash =
          hopProgress >= 0 && hopProgress < 0.18
            ? 1 - Math.sin((hopProgress / 0.18) * Math.PI) * 0.12
            : 1;
        pivot.scale.set(2 - squash, squash, 2 - squash);
        renderer.render(scene, camera);
      };
      const loop = (): void => {
        renderFrame();
        frameRequest = isVisible && !document.hidden ? requestAnimationFrame(loop) : 0;
      };
      const resume = (): void => {
        if (frameRequest === 0 && isVisible && !document.hidden && !prefersReducedMotion) {
          frameRequest = requestAnimationFrame(loop);
        }
      };
      const intersectionObserver = new IntersectionObserver(([entry]) => {
        isVisible = entry?.isIntersecting ?? true;
        resume();
      });
      intersectionObserver.observe(host);
      const handleVisibilityChange = (): void => {
        resume();
      };
      document.addEventListener("visibilitychange", handleVisibilityChange);

      if (prefersReducedMotion) {
        renderFrame();
        // A click still gets a reaction, played as a short run of frames.
        host.addEventListener("pointerdown", () => {
          const until = performance.now() + 700;
          const step = (): void => {
            renderFrame();
            if (performance.now() < until) {
              requestAnimationFrame(step);
            }
          };
          requestAnimationFrame(step);
        });
      } else {
        frameRequest = requestAnimationFrame(loop);
      }
      setStatus("ready");

      cleanUpScene = () => {
        cancelAnimationFrame(frameRequest);
        intersectionObserver.disconnect();
        resizeObserver.disconnect();
        document.removeEventListener("visibilitychange", handleVisibilityChange);
        window.removeEventListener("pointermove", handlePointerMove);
        host.removeEventListener("pointerdown", handlePointerDown);
        model.traverse((object) => {
          if (isMesh(object)) {
            disposeMesh(object);
          }
        });
        timer.dispose();
        environmentTexture.dispose();
        environmentGenerator.dispose();
        renderer.dispose();
        renderer.domElement.remove();
      };
    }

    startScene(container).catch(() => {
      if (!lifecycle.isDisposed) {
        setStatus("failed");
      }
    });

    return () => {
      lifecycle.isDisposed = true;
      cleanUpScene?.();
    };
  }, []);

  return (
    <div className={joinClassNames("relative isolate", className)}>
      <div aria-hidden="true" className="chop-stage-glow absolute inset-0 -z-10" />
      {status === "failed" ? (
        fallback
      ) : (
        <div
          ref={containerRef}
          aria-hidden="true"
          data-testid="snibbu-stage"
          className={joinClassNames(
            "size-full cursor-pointer transition-opacity duration-700",
            status === "ready" ? "opacity-100" : "opacity-0",
          )}
        />
      )}
    </div>
  );
}

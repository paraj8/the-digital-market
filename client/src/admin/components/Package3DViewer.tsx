import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import {
  Box,
  Expand,
  Eye,
  EyeOff,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

export interface PackagePlacement {
  placementId?: string;
  packageId?: string;
  productId?: string;
  variantId?: string | null;
  productName?: string;
  sku?: string;
  originalDimensionsCm?: {
    lengthCm: number;
    widthCm: number;
    heightCm: number;
  };
  orientedDimensionsCm?: {
    lengthCm: number;
    widthCm: number;
    heightCm: number;
  };
  xCm?: number;
  yCm?: number;
  zCm?: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
  x?: number;
  y?: number;
  z?: number;
  orientation?: string;
  rotation?: string;
  weightKg?: number;
}

export interface Package3DData {
  packageNumber: number;
  lengthCm: number;
  widthCm: number;
  heightCm: number;
  internalDimensionsCm?: {
    lengthCm: number;
    widthCm: number;
    heightCm: number;
  };
  placements?: PackagePlacement[];
  contents?: Array<{
    productId?: string;
    sku?: string;
    quantity?: number;
  }>;
}

const palette = [
  "#8b5cf6",
  "#22d3ee",
  "#f59e0b",
  "#10b981",
  "#ec4899",
  "#60a5fa",
];

const supportsWebGL = () => {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
      (canvas.getContext("webgl") || canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
};

function TextFallback({
  data,
  showBoundaries,
}: {
  data: Package3DData;
  showBoundaries: boolean;
}) {
  const scale = 3.2;
  const width = data.lengthCm * scale;
  const height = data.heightCm * scale;
  return (
    <div className="flex min-h-72 items-center justify-center overflow-auto rounded-xl border border-white/10 bg-slate-950/60 p-4">
      <svg
        role="img"
        aria-label="Two-dimensional package placement fallback"
        viewBox={`0 0 ${Math.max(width + 80, 240)} ${Math.max(height + 80, 220)}`}
        className="max-h-72 w-full"
      >
        {showBoundaries && (
          <rect
            x="40"
            y="40"
            width={width}
            height={height}
            fill="rgba(139,92,246,0.04)"
            stroke="#8b5cf6"
            strokeDasharray="6 4"
          />
        )}
        {data.placements?.map((placement, index) => {
          const oriented = placement.orientedDimensionsCm;
          const pw = (oriented?.lengthCm ?? placement.lengthCm ?? 1) * scale;
          const ph = (oriented?.heightCm ?? placement.heightCm ?? 1) * scale;
          const px = 40 + (placement.xCm ?? placement.x ?? 0) * scale;
          const py = 40 + ((data.heightCm - (placement.zCm ?? placement.z ?? 0)) * scale - ph);
          return (
            <g key={placement.placementId || index}>
              <rect
                x={px}
                y={py}
                width={pw}
                height={ph}
                rx="3"
                fill={palette[index % palette.length]}
                fillOpacity="0.75"
                stroke="#e9d5ff"
              />
              <text
                x={px + 5}
                y={py + 14}
                fill="white"
                fontSize="10"
              >
                {placement.sku || placement.productName || `Item ${index + 1}`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export default function Package3DViewer({
  packages,
}: {
  packages: Package3DData[];
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const meshesRef = useRef<THREE.Mesh[]>([]);
  const fullscreenRef = useRef<HTMLDivElement>(null);
  const scrollPositionRef = useRef({ x: 0, y: 0 });
  const previousOverflowRef = useRef("");
  const [fullscreen, setFullscreen] = useState(false);
  const [packageIndex, setPackageIndex] = useState(0);
  const [showBoundaries, setShowBoundaries] = useState(true);
  const [exploded, setExploded] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const webGL = supportsWebGL();

  const data = packages[packageIndex] || packages[0];

  const fitCamera = () => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls || !data) return;
    const maxDimension = Math.max(
      data.lengthCm,
      data.widthCm,
      data.heightCm
    );
    const distance = Math.max(maxDimension * 2.5, 20);
    camera.position.set(distance, distance * 0.75, distance);
    controls.target.set(
      data.lengthCm / 2,
      data.heightCm / 2,
      data.widthCm / 2
    );
    controls.update();
  };

  useEffect(() => {
    const handleFullscreenChange = () => {
      const active = document.fullscreenElement === fullscreenRef.current;
      setFullscreen(active);
      if (active) {
        scrollPositionRef.current = {
          x: window.scrollX,
          y: window.scrollY,
        };
        previousOverflowRef.current =
          document.body.style.overflow;
        document.body.style.overflow = "hidden";
      } else {
        document.body.style.overflow =
          previousOverflowRef.current;
        window.scrollTo({
          left: scrollPositionRef.current.x,
          top: scrollPositionRef.current.y,
        });
      }
      window.requestAnimationFrame(() => fitCamera());
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      if (document.fullscreenElement === fullscreenRef.current) {
        void document.exitFullscreen();
      }
      document.body.style.overflow = previousOverflowRef.current;
    };
  }, [data]);

  useEffect(() => {
    if (!webGL || !mountRef.current || !data) return;
    const mount = mountRef.current;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#090e1a");
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(
      36,
      mount.clientWidth / Math.max(mount.clientHeight, 1),
      0.1,
      1000
    );
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(mount.clientWidth, mount.clientHeight);
    mount.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controlsRef.current = controls;

    scene.add(new THREE.HemisphereLight("#ffffff", "#312e81", 2));
    const keyLight = new THREE.DirectionalLight("#ffffff", 2);
    keyLight.position.set(30, 40, 30);
    scene.add(keyLight);

    const resize = () => {
      if (!mount.clientWidth || !mount.clientHeight) return;
      camera.aspect = mount.clientWidth / mount.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(mount.clientWidth, mount.clientHeight);
      fitCamera();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(mount);

    const maxDimension = Math.max(data.lengthCm, data.widthCm, data.heightCm);
    const cameraDistance = Math.max(maxDimension * 2.2, 20);
    camera.position.set(cameraDistance, cameraDistance * 0.75, cameraDistance);
    controls.target.set(data.lengthCm / 2, data.heightCm / 2, data.widthCm / 2);
    controls.update();

    let frame = 0;
    const animate = () => {
      frame = window.requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      window.cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [webGL, data]);

  useEffect(() => {
    if (!webGL || !sceneRef.current || !data) return;
    const scene = sceneRef.current;
    meshesRef.current.forEach((mesh) => {
      scene.remove(mesh);
      mesh.geometry.dispose();
      if (Array.isArray(mesh.material)) {
        mesh.material.forEach((material) => material.dispose());
      } else {
        mesh.material.dispose();
      }
    });
    meshesRef.current = [];

    if (showBoundaries) {
      const boundaryGeometry = new THREE.BoxGeometry(
        data.lengthCm,
        data.heightCm,
        data.widthCm
      );
      const boundary = new THREE.Mesh(
        boundaryGeometry,
        new THREE.MeshBasicMaterial({
          color: "#8b5cf6",
          transparent: true,
          opacity: 0.08,
          wireframe: true,
        })
      );
      boundary.position.set(
        data.lengthCm / 2,
        data.heightCm / 2,
        data.widthCm / 2
      );
      scene.add(boundary);
      meshesRef.current.push(boundary);
    }

    data.placements?.forEach((placement, index) => {
      const oriented = placement.orientedDimensionsCm;
      const lengthCm =
        oriented?.lengthCm ?? placement.lengthCm ?? placement.originalDimensionsCm?.lengthCm ?? 1;
      const widthCm =
        oriented?.widthCm ?? placement.widthCm ?? placement.originalDimensionsCm?.widthCm ?? 1;
      const heightCm =
        oriented?.heightCm ?? placement.heightCm ?? placement.originalDimensionsCm?.heightCm ?? 1;
      const xCm = placement.xCm ?? placement.x ?? 0;
      const yCm = placement.yCm ?? placement.y ?? 0;
      const zCm = placement.zCm ?? placement.z ?? 0;
      const selected =
        selectedId ===
        (placement.placementId || `${placement.productId || "item"}-${index}`);
      const geometry = new THREE.BoxGeometry(lengthCm, heightCm, widthCm);
      const material = new THREE.MeshStandardMaterial({
        color: palette[index % palette.length],
        transparent: true,
        opacity: selected ? 1 : 0.82,
        roughness: 0.55,
        metalness: 0.05,
        emissive: selected ? new THREE.Color("#4c1d95") : new THREE.Color("#000000"),
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(
        xCm + lengthCm / 2,
        zCm + heightCm / 2 +
          (exploded ? (index % 3 - 1) * 3 : 0),
        yCm + widthCm / 2
      );
      mesh.userData.placementId =
        placement.placementId || `${placement.productId || "item"}-${index}`;
      mesh.userData.placement = placement;
      scene.add(mesh);
      meshesRef.current.push(mesh);
    });
  }, [webGL, data, showBoundaries, exploded, selectedId]);

  useEffect(() => {
    if (!webGL || !mountRef.current) return;
    const mount = mountRef.current;
    const handleClick = (event: MouseEvent) => {
      const camera = cameraRef.current;
      if (!camera || !sceneRef.current) return;
      const rect = mount.getBoundingClientRect();
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(meshesRef.current, false)[0];
      if (hit?.object.userData.placementId) {
        setSelectedId(String(hit.object.userData.placementId));
      }
    };
    mount.addEventListener("click", handleClick);
    return () => mount.removeEventListener("click", handleClick);
  }, [webGL]);

  const setCameraView = (view: "iso" | "front" | "top" | "side") => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls || !data) return;
    const distance = Math.max(
      data.lengthCm,
      data.widthCm,
      data.heightCm
    ) * 2.2;
    const target = new THREE.Vector3(
      data.lengthCm / 2,
      data.heightCm / 2,
      data.widthCm / 2
    );
    if (view === "front") camera.position.set(target.x, target.y, target.z + distance);
    if (view === "top") camera.position.set(target.x, target.y + distance, target.z);
    if (view === "side") camera.position.set(target.x + distance, target.y, target.z);
    if (view === "iso") {
      camera.position.set(
        target.x + distance,
        target.y + distance * 0.75,
        target.z + distance
      );
    }
    controls.target.copy(target);
    controls.update();
  };

  const zoomCamera = (factor: number) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    const offset = camera.position.clone().sub(controls.target);
    const distance = Math.max(
      offset.length() * factor,
      1
    );
    offset.setLength(distance);
    camera.position.copy(controls.target).add(offset);
    controls.update();
  };

  const selectedPlacement = data?.placements?.find(
    (placement, index) =>
      (placement.placementId || `${placement.productId || "item"}-${index}`) ===
      selectedId
  );

  const legend = useMemo(
    () =>
      data?.placements?.map((placement, index) => ({
        id: placement.placementId || `${placement.productId || "item"}-${index}`,
        label: placement.sku || placement.productName || `Item ${index + 1}`,
        color: palette[index % palette.length],
      })) || [],
    [data]
  );

  if (!data) {
    return (
      <p className="text-sm text-gray-400">
        Detailed placement visualization is unavailable.
      </p>
    );
  }

  return (
    <section
      ref={fullscreenRef}
      className={`min-w-0 overflow-hidden rounded-xl border border-white/10 bg-slate-950/40 p-3 ${
        fullscreen ? "fixed inset-0 z-[70] h-screen w-screen rounded-none p-4" : ""
      }`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-white">
          <Box size={16} className="text-violet-300" />
          Package {data.packageNumber} · 3D layout
        </div>
        {packages.length > 1 && (
          <label className="text-xs text-gray-400">
            Package
            <select
              value={packageIndex}
              onChange={(event) => setPackageIndex(Number(event.target.value))}
              className="ml-2 rounded-lg border border-white/10 bg-slate-950 px-2 py-1 text-gray-200"
            >
              {packages.map((pkg, index) => (
                <option key={pkg.packageNumber} value={index}>
                  {pkg.packageNumber}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="mb-3 flex flex-wrap gap-2">
        {(["iso", "front", "top", "side"] as const).map((view) => (
          <button
            key={view}
            type="button"
            onClick={() => setCameraView(view)}
            className="rounded-lg border border-white/10 px-2 py-1.5 text-xs text-gray-300 hover:bg-white/5"
          >
            {view === "iso" ? "Isometric" : view[0].toUpperCase() + view.slice(1)}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setCameraView("iso")}
          className="rounded-lg border border-white/10 p-2 text-gray-300"
          aria-label="Reset camera"
        >
          <RotateCcw size={15} />
        </button>
        <button
          type="button"
          onClick={() => zoomCamera(0.8)}
          className="rounded-lg border border-white/10 p-2 text-gray-300"
          aria-label="Zoom in"
        >
          <ZoomIn size={15} />
        </button>
        <button
          type="button"
          onClick={() => zoomCamera(1.25)}
          className="rounded-lg border border-white/10 p-2 text-gray-300"
          aria-label="Zoom out"
        >
          <ZoomOut size={15} />
        </button>
        <button
          type="button"
          onClick={() => fitCamera()}
          className="rounded-lg border border-white/10 px-2 py-1.5 text-xs text-gray-300"
        >
          Fit to view
        </button>
        <button
          type="button"
          onClick={() => setShowBoundaries((current) => !current)}
          className="rounded-lg border border-white/10 p-2 text-gray-300"
          aria-label={showBoundaries ? "Hide package boundaries" : "Show package boundaries"}
        >
          {showBoundaries ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
        <button
          type="button"
          onClick={() => setExploded((current) => !current)}
          className="rounded-lg border border-violet-500/30 px-2 py-1.5 text-xs text-violet-200"
          aria-pressed={exploded}
        >
          {exploded ? "Joined view" : "Exploded view"}
        </button>
        <button
          type="button"
          onClick={() => {
            if (document.fullscreenElement) {
              void document.exitFullscreen();
            } else {
              void fullscreenRef.current?.requestFullscreen();
            }
          }}
          className="rounded-lg border border-white/10 p-2 text-gray-300"
          aria-label="Expand viewer"
        >
          <Expand size={15} />
        </button>
      </div>

      {webGL ? (
        <div
          ref={mountRef}
          className={`w-full rounded-xl border border-white/10 ${
            fullscreen ? "h-[calc(100vh-180px)] min-h-72" : "h-72"
          }`}
          aria-label="Interactive 3D package viewer"
        />
      ) : (
        <TextFallback data={data} showBoundaries={showBoundaries} />
      )}

      <div className="mt-3 flex flex-wrap gap-2" aria-label="Product colour legend">
        {legend.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSelectedId(item.id)}
            className="flex items-center gap-1 rounded-full border border-white/10 px-2 py-1 text-xs text-gray-300"
          >
            <span
              className="size-2.5 rounded-sm"
              style={{ backgroundColor: item.color }}
            />
            {item.label}
          </button>
        ))}
      </div>

      {selectedPlacement && (
        <p className="mt-3 text-xs text-gray-300">
          Selected: {selectedPlacement.sku || selectedPlacement.productName || "Item"} ·{" "}
          {(selectedPlacement.orientedDimensionsCm?.lengthCm ??
            selectedPlacement.lengthCm ??
            0)} ×{" "}
          {(selectedPlacement.orientedDimensionsCm?.widthCm ??
            selectedPlacement.widthCm ??
            0)} ×{" "}
          {(selectedPlacement.orientedDimensionsCm?.heightCm ??
            selectedPlacement.heightCm ??
            0)} cm · X{" "}
          {selectedPlacement.xCm ?? selectedPlacement.x ?? 0}, Y{" "}
          {selectedPlacement.yCm ?? selectedPlacement.y ?? 0}, Z{" "}
          {selectedPlacement.zCm ?? selectedPlacement.z ?? 0}
        </p>
      )}

      <p className="mt-2 text-xs text-gray-500">
        External: {data.lengthCm} × {data.widthCm} × {data.heightCm} cm
      </p>
    </section>
  );
}

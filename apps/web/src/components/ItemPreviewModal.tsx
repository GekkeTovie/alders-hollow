"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { createItemPlaceholder, fitItemModel, loadItemModel, safeItemAssetUrl } from "@/scene/ItemAssets";
import { effectModifierLines } from "@/lib/v21Ui";
import { AssetStatusBadge, CategoryBadge, ItemThumb, MetaRow, type ItemPreviewModel } from "./V21Bits";
import { Modal } from "./Modal";

function disposeObject(object: THREE.Object3D) {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const material = mesh.material;
      if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
      else material?.dispose();
    }
  });
}

/** Rotating 3D turntable: loads the TRELLIS GLB when ready, otherwise a category placeholder. */
function ItemTurntable({ model }: { model: ItemPreviewModel }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    let renderer: THREE.WebGLRenderer | null = null;
    let raf = 0;
    let pivot: THREE.Group | null = null;
    let observer: ResizeObserver | null = null;
    const disposers: Array<() => void> = [];

    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      const startWidth = container.clientWidth || 280;
      const startHeight = container.clientHeight || 280;
      renderer.setSize(startWidth, startHeight, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      renderer.domElement.style.display = "block";
      container.appendChild(renderer.domElement);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(34, startWidth / Math.max(1, startHeight), 0.1, 30);
      camera.position.set(0, 0.55, 3.3);
      camera.lookAt(0, 0.2, 0);

      scene.add(new THREE.AmbientLight(0xffe8c8, 0.85));
      const key = new THREE.DirectionalLight(0xfff1d6, 1.7);
      key.position.set(2.4, 3.2, 2.6);
      scene.add(key);
      const cyanRim = new THREE.PointLight(0x38bdf8, 1.1, 8);
      cyanRim.position.set(-2, 1.2, -1.6);
      scene.add(cyanRim);
      const amberFill = new THREE.PointLight(0xffb84c, 1.0, 8);
      amberFill.position.set(1.8, 1.1, 1.8);
      scene.add(amberFill);

      const turntable = new THREE.Group();
      scene.add(turntable);
      pivot = turntable;

      const addPlaceholder = () => {
        if (cancelled || !pivot) return;
        const placeholder = createItemPlaceholder(model.slug, { category: model.category, size: 1.2 });
        placeholder.position.y = -0.45;
        pivot.add(placeholder);
      };

      const modelUrl = safeItemAssetUrl(model.modelGlbUrl, "model");
      if (modelUrl) {
        void loadItemModel(modelUrl).then((loaded) => {
          if (cancelled || !pivot) {
            if (loaded) disposeObject(loaded);
            return;
          }
          if (loaded) {
            fitItemModel(loaded, 1.2);
            loaded.position.y -= 0.45;
            pivot.add(loaded);
          } else {
            addPlaceholder();
          }
        });
      } else {
        addPlaceholder();
      }

      const resize = () => {
        if (cancelled || !container) return;
        const width = container.clientWidth || 280;
        const height = container.clientHeight || 280;
        if (renderer) renderer.setSize(width, height, false);
        camera.aspect = width / Math.max(1, height);
        camera.updateProjectionMatrix();
      };
      resize();
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(resize);
        observer.observe(container);
      }
      disposers.push(() => observer?.disconnect());

      const clock = new THREE.Clock();
      const tick = () => {
        if (cancelled || !renderer) return;
        const delta = clock.getDelta();
        if (pivot) pivot.rotation.y += delta * 0.65;
        renderer.render(scene, camera);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      disposers.push(() => {
        if (pivot) disposeObject(pivot);
      });
    } catch {
      setWebglError(true);
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      for (const dispose of disposers) dispose();
      if (renderer) {
        renderer.dispose();
        renderer.domElement.remove();
        renderer = null;
      }
    };
  }, [model.slug, model.category, model.modelGlbUrl]);

  if (webglError) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center">
        <ItemThumb
          slug={model.slug}
          name={model.name}
          category={model.category}
          photoUrl={model.photoUrl}
          ready={model.assetStatus === "ready"}
          className="h-24 w-24"
          iconClassName="h-10 w-10"
        />
        <p className="text-[11px] text-white/45">3D preview is not available in this browser.</p>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      data-testid="item-turntable"
      className="h-[220px] w-full touch-none overflow-hidden rounded-xl border border-white/10 bg-[radial-gradient(circle_at_50%_35%,rgba(255,184,76,0.12),transparent_60%),#0E0B08] sm:h-[260px]"
      role="img"
      aria-label={`Rotating 3D preview of ${model.name}`}
    />
  );
}

export function ItemPreviewModal({
  model,
  eyebrow = "Item · 3D turntable",
  onClose,
}: {
  model: ItemPreviewModel | null;
  eyebrow?: string;
  onClose: () => void;
}) {
  const modifierLines = model ? effectModifierLines(model.effects) : [];
  return (
    <Modal
      open={model !== null}
      onClose={onClose}
      title={model?.name ?? "Item"}
      eyebrow={eyebrow}
      maxWidth="max-w-3xl"
    >
      {model ? (
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="min-w-0 space-y-2.5">
            <ItemTurntable key={`${model.slug}:${model.modelGlbUrl ?? "placeholder"}`} model={model} />
            <div className="flex flex-wrap items-center gap-1.5">
              <CategoryBadge category={model.category} />
              <AssetStatusBadge status={model.assetStatus} />
            </div>
            <p className="font-mono text-[10px] text-white/35">
              {model.assetStatus === "ready"
                ? "3D model and studio photo are ready."
                : "Simple placeholder until the real 3D model and photo are ready."}
            </p>
          </div>

          <div className="min-w-0 space-y-3">
            {model.description ? (
              <p className="text-sm leading-relaxed text-hollow-parchment/75">{model.description}</p>
            ) : null}

            {modifierLines.length > 0 ? (
              <div>
                <p className="mb-1 font-mono text-[9px] uppercase tracking-[0.14em] text-white/40">Effects</p>
                <div className="flex flex-wrap gap-1.5">
                  {modifierLines.map((line) => (
                    <span
                      key={line}
                      className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-hollow-parchment/80"
                    >
                      {line}
                    </span>
                  ))}
                </div>
              </div>
            ) : null}

            {model.alchemyTags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {model.alchemyTags.map((tag) => (
                  <span key={tag} className="rounded-full border border-white/10 px-2 py-0.5 text-[10px] text-white/50">
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}

            <div className="rounded-xl border border-white/10 bg-white/[0.025] px-3 py-1">
              {model.meta.map((row) => (
                <MetaRow key={row.label} label={row.label}>
                  {row.value}
                </MetaRow>
              ))}
              {model.inventedBy ? <MetaRow label="Invented by">{model.inventedBy}</MetaRow> : null}
            </div>

            {model.assetStatus === "ready" && model.photoUrl ? (
              <div className="flex items-center gap-2">
                <ItemThumb
                  slug={model.slug}
                  name={model.name}
                  category={model.category}
                  photoUrl={model.photoUrl}
                  ready
                  className="h-14 w-14"
                />
                <p className="text-[11px] leading-relaxed text-white/45">Studio photo rendered from the 3D model.</p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

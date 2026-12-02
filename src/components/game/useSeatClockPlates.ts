"use client";
// The per-seat decision clocks as 3D plates on the table (model: lib/multiplayer/seatClockPlates.ts). Same look family as the life plate (dark rounded plate, gold border,
// bold Arial) but about 2x as wide. The plates live in their own group OUTSIDE the board's dynamic group, so a scene rebuild never touches them; the countdown redraws only
// the waited-for plate's canvas (and only when its text changes), never the scene.
import { useEffect, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import { CLOCK_PLATE_ASPECT, CLOCK_PLATE_WIDTH, clockPlateSeats, plateDisplay, plateWorldPosition, type PlateArea, type PlateDisplay, type SeatClocks } from "@/lib/multiplayer/seatClockPlates";

const W = 440;
const H = 188;

interface Plate { seatId: string; name: string; context: CanvasRenderingContext2D; texture: THREE.CanvasTexture; drawn: string }

function roundPath(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawPlate(plate: Plate, d: PlateDisplay) {
  const sig = `${d.state}|${d.text}|${d.rope === undefined ? "" : Math.round(d.rope * 60)}`;
  if (sig === plate.drawn) return;
  plate.drawn = sig;
  const c = plate.context;
  c.clearRect(0, 0, W, H);
  const idle = d.state === "idle";
  const hot = d.state === "warning" || d.state === "expired";
  c.save();
  if (!idle) { c.shadowColor = hot ? "rgba(255,59,31,0.9)" : "rgba(215,179,90,0.9)"; c.shadowBlur = 14; }
  c.fillStyle = "rgba(10,12,9,0.92)";
  roundPath(c, 8, 8, W - 16, H - 16, 22);
  c.fill();
  c.restore();
  c.strokeStyle = hot ? "#ff3b1f" : idle ? "rgba(215,179,90,0.4)" : "rgba(235,200,100,1)";
  c.lineWidth = idle ? 3 : 6;
  roundPath(c, 8, 8, W - 16, H - 16, 22);
  c.stroke();
  c.globalAlpha = idle ? 0.55 : 1;
  c.textAlign = "center";
  c.fillStyle = "#f2f0e8";
  c.font = "bold 22px Arial";
  c.fillText(plate.name.toUpperCase().slice(0, 22), W / 2, 42);
  c.fillStyle = hot ? "#ff6a52" : "#73b47a";
  c.font = "bold 84px Arial";
  c.fillText(d.text, W / 2, 122);
  if (d.rope !== undefined) {
    const barW = W - 80;
    c.fillStyle = "rgba(255,255,255,0.15)";
    roundPath(c, 40, 138, barW, 14, 7);
    c.fill();
    if (d.rope > 0) {
      const grad = c.createLinearGradient(40, 0, 40 + barW, 0);
      grad.addColorStop(0, "#ff3b1f");
      grad.addColorStop(1, "#ffb21f");
      c.fillStyle = grad;
      roundPath(c, 40, 138, Math.max(14, barW * d.rope), 14, 7);
      c.fill();
    }
  }
  c.globalAlpha = 1;
  plate.texture.needsUpdate = true;
}

export function useSeatClockPlates(
  sceneRef: MutableRefObject<THREE.Scene | null>,
  seats: { id: string; name: string }[],
  areas: PlateArea[],
  clocks: SeatClocks | undefined | null
) {
  const plates = useRef<Plate[]>([]);
  const ids = clockPlateSeats(clocks, seats.map((s) => s.id));
  const layoutKey = ids.map((id) => `${id}:${seats.find((s) => s.id === id)?.name}`).join("|");

  // build / rebuild the plates only when WHICH seats have one (or a name) changes
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || ids.length === 0) { plates.current = []; return; }
    const group = new THREE.Group();
    const built: Plate[] = [];
    seats.forEach((seat, index) => {
      if (!ids.includes(seat.id)) return;
      const area = areas[index] ?? areas[0];
      const canvas = document.createElement("canvas");
      canvas.width = W;
      canvas.height = H;
      const context = canvas.getContext("2d");
      if (!context) return;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CLOCK_PLATE_WIDTH, CLOCK_PLATE_WIDTH * CLOCK_PLATE_ASPECT), new THREE.MeshBasicMaterial({ map: texture, transparent: true, side: THREE.DoubleSide }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = area.rot; // upright from the seat's own side, like its life plate
      const pos = plateWorldPosition(area);
      mesh.position.set(pos.x, 0.12, pos.z);
      group.add(mesh);
      const plate: Plate = { seatId: seat.id, name: seat.name, context, texture, drawn: "" };
      drawPlate(plate, plateDisplay(seat.id, undefined, 0));
      built.push(plate);
    });
    scene.add(group);
    plates.current = built;
    return () => {
      scene.remove(group);
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.geometry) return;
        mesh.geometry.dispose();
        const m = mesh.material as THREE.MeshBasicMaterial;
        m.map?.dispose();
        m.dispose();
      });
      plates.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey]);

  // the countdown: the wire's remainingMs as of when it arrived (re-keyed per wire) plus local elapsed time; redraws the waited-for plate only
  const wire = clocks?.wire;
  const wireKey = clocks ? clocks.key : "";
  useEffect(() => {
    const receivedAt = Date.now();
    const paint = () => {
      const elapsed = Date.now() - receivedAt;
      for (const plate of plates.current) drawPlate(plate, plateDisplay(plate.seatId, wire, elapsed));
    };
    paint();
    if (!wire) return;
    const id = setInterval(paint, 250);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wireKey, wire?.seat, layoutKey]);
}

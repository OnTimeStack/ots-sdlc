// Pixel boxes use [left, top, width, height] in a shared coordinate system.
function validate(boxes) {
  if (!Array.isArray(boxes) || boxes.length > 512)
    throw new RangeError("Expected up to 512 regions");
  for (const box of boxes) {
    if (
      !Array.isArray(box) ||
      box.length !== 4 ||
      ![...box].every((v) => Number.isFinite(v) && v >= 0 && v <= 1e8) ||
      box[2] < 1 ||
      box[3] < 1
    )
      throw new RangeError("Expected finite nonempty pixel boxes");
  }
}

function overlap([x, y, w, h], [left, top, width, height]) {
  const dx = Math.min(x + w, left + width) - Math.max(x, left);
  const dy = Math.min(y + h, top + height) - Math.max(y, top);
  const common = Math.max(dx, 0) * Math.max(dy, 0);
  return common / (w * h + width * height - common);
}

// Maximum-cardinality matching. An earlier match can move to a different target
// so an ambiguous detection need not hide a valid one-to-one assignment.
export function scoreRegions(reference, detections, minimumIoU = 0.5) {
  validate(reference);
  validate(detections);
  if (!Number.isFinite(minimumIoU) || minimumIoU <= 0 || minimumIoU > 1)
    throw new RangeError("Invalid intersection over union threshold");
  const edges = detections.map((box) =>
    reference
      .map((target, index) => ({ index, iou: overlap(box, target) }))
      .filter(({ iou }) => iou >= minimumIoU)
      .sort((a, b) => b.iou - a.iou),
  );
  const assigned = reference.map(() => null);
  function assign(detection, visited) {
    for (const { index, iou } of edges[detection]) {
      if (visited.has(index)) continue;
      visited.add(index);
      const prior = assigned[index];
      if (!prior || assign(prior.detection, visited)) {
        assigned[index] = { reference: index, detection, iou };
        return true;
      }
    }
    return false;
  }
  const extras = [];
  const duplicates = [];
  for (const [index, candidates] of edges.entries()) {
    if (!candidates.length) extras.push(index);
    else if (!assign(index, new Set())) duplicates.push(index);
  }
  const missed = assigned.flatMap((match, i) => (match ? [] : [i]));
  return {
    pass: !missed.length && !extras.length && !duplicates.length,
    matches: assigned.filter(Boolean),
    missed,
    extras,
    duplicates,
  };
}

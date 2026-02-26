'use strict';

const image1Input = document.getElementById('image1');
const image2Input = document.getElementById('image2');
const preview1 = document.getElementById('preview1');
const preview2 = document.getElementById('preview2');
const compareBtn = document.getElementById('compare-btn');
const resultSection = document.getElementById('result-section');
const diffCanvas = document.getElementById('diff-canvas');
const overlayCanvas = document.getElementById('overlay-canvas');
const thresholdInput = document.getElementById('threshold');
const thresholdValue = document.getElementById('threshold-value');
const diffStats = document.getElementById('diff-stats');
const downloadBtn = document.getElementById('download-btn');
const tabs = document.querySelectorAll('.tab');

let img1 = null;
let img2 = null;
let previewUrl1 = null;
let previewUrl2 = null;

// ── Utility ──────────────────────────────────────────────────────────────────

/**
 * Load an Image object from a File.
 * @param {File} file
 * @returns {Promise<HTMLImageElement>}
 */
function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Failed to load image: ${file.name}`));
    };
    img.src = url;
  });
}

/**
 * Draw an image onto a canvas and return its ImageData.
 * @param {HTMLImageElement} img
 * @param {number} width
 * @param {number} height
 * @returns {ImageData}
 */
function getImageData(img, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

// ── File input handlers ───────────────────────────────────────────────────────

async function handleFileChange(input, preview, slot) {
  const file = input.files[0];
  if (!file) return;
  try {
    const img = await loadImage(file);
    // Revoke any previous preview URL to avoid memory leaks, then create a new one
    if (slot === 1) {
      if (previewUrl1) URL.revokeObjectURL(previewUrl1);
      previewUrl1 = URL.createObjectURL(file);
      img1 = img;
      preview1.src = previewUrl1;
      preview1.classList.add('visible');
    } else {
      if (previewUrl2) URL.revokeObjectURL(previewUrl2);
      previewUrl2 = URL.createObjectURL(file);
      img2 = img;
      preview2.src = previewUrl2;
      preview2.classList.add('visible');
    }
    // Hide "drop" label when image is loaded
    const dropZone = input.closest('.drop-zone');
    dropZone.querySelector('.drop-label').style.display = 'none';
    updateCompareButton();
  } catch (err) {
    alert(err.message);
  }
}

image1Input.addEventListener('change', () => handleFileChange(image1Input, preview1, 1));
image2Input.addEventListener('change', () => handleFileChange(image2Input, preview2, 2));

function updateCompareButton() {
  compareBtn.disabled = !(img1 && img2);
}

// ── Drag-and-drop ─────────────────────────────────────────────────────────────

document.querySelectorAll('.drop-zone').forEach((zone) => {
  zone.addEventListener('dragover', (e) => {
    e.preventDefault();
    zone.classList.add('drag-over');
  });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('drag-over');
    const file = e.dataTransfer.files[0];
    if (!file || !file.type.startsWith('image/')) return;
    const input = zone.querySelector('input[type="file"]');
    // Assign file to the input via DataTransfer
    const dt = new DataTransfer();
    dt.items.add(file);
    input.files = dt.files;
    input.dispatchEvent(new Event('change'));
  });
});

// ── Threshold slider ──────────────────────────────────────────────────────────

thresholdInput.addEventListener('input', () => {
  thresholdValue.textContent = thresholdInput.value;
});

// ── Core comparison ───────────────────────────────────────────────────────────

/**
 * Compare two images and draw a diff image where differing pixels are
 * highlighted in a semi-transparent red overlay.
 *
 * Both images are scaled to the dimensions of the larger image before
 * comparison so that photos of different sizes can still be compared.
 *
 * @param {HTMLImageElement} imgA
 * @param {HTMLImageElement} imgB
 * @param {number} threshold  0-100; pixel channel delta tolerance
 * @returns {{ diffCount: number, totalPixels: number }}
 */
function compareImages(imgA, imgB, threshold) {
  const width = Math.max(imgA.naturalWidth, imgB.naturalWidth);
  const height = Math.max(imgA.naturalHeight, imgB.naturalHeight);

  const dataA = getImageData(imgA, width, height);
  const dataB = getImageData(imgB, width, height);

  // ── Diff canvas ────────────────────────────────────────────────────────────
  diffCanvas.width = width;
  diffCanvas.height = height;
  const diffCtx = diffCanvas.getContext('2d');
  // Start with image A as the base
  diffCtx.drawImage(imgA, 0, 0, width, height);
  const diffImageData = diffCtx.getImageData(0, 0, width, height);
  const diffData = diffImageData.data;

  // ── Overlay canvas ─────────────────────────────────────────────────────────
  overlayCanvas.width = width;
  overlayCanvas.height = height;
  const overlayCtx = overlayCanvas.getContext('2d');
  // Draw image A at 50% opacity then image B at 50% opacity
  overlayCtx.globalAlpha = 0.5;
  overlayCtx.drawImage(imgA, 0, 0, width, height);
  overlayCtx.globalAlpha = 0.5;
  overlayCtx.drawImage(imgB, 0, 0, width, height);
  overlayCtx.globalAlpha = 1;

  // ── Pixel comparison ───────────────────────────────────────────────────────
  // Scale 0-100 sensitivity range to 0-255 RGB channel delta
  const THRESHOLD_SCALE = 2.55;
  const scaledThreshold = threshold * THRESHOLD_SCALE;
  let diffCount = 0;

  // Prepare highlight data for the overlay canvas in a single pass
  const highlightCanvas = document.createElement('canvas');
  highlightCanvas.width = width;
  highlightCanvas.height = height;
  const hlCtx = highlightCanvas.getContext('2d');
  const overlayHighlight = hlCtx.createImageData(width, height);
  const ohData = overlayHighlight.data;

  for (let i = 0; i < dataA.data.length; i += 4) {
    const dr = Math.abs(dataA.data[i] - dataB.data[i]);
    const dg = Math.abs(dataA.data[i + 1] - dataB.data[i + 1]);
    const db = Math.abs(dataA.data[i + 2] - dataB.data[i + 2]);

    if (dr > scaledThreshold || dg > scaledThreshold || db > scaledThreshold) {
      // Diff canvas: replace pixel with vivid red
      diffData[i] = 255;       // R
      diffData[i + 1] = 30;    // G
      diffData[i + 2] = 30;    // B
      diffData[i + 3] = 220;   // A
      // Overlay canvas: semi-transparent red highlight
      ohData[i] = 255;
      ohData[i + 1] = 30;
      ohData[i + 2] = 30;
      ohData[i + 3] = 140;
      diffCount++;
    }
  }

  diffCtx.putImageData(diffImageData, 0, 0);

  // Composite the highlight onto the blended overlay using drawImage so that
  // putImageData's transparent pixels don't erase the underlying blend.
  hlCtx.putImageData(overlayHighlight, 0, 0);
  overlayCtx.drawImage(highlightCanvas, 0, 0);

  return { diffCount, totalPixels: width * height };
}

// ── Compare button ────────────────────────────────────────────────────────────

compareBtn.addEventListener('click', () => {
  if (!img1 || !img2) return;

  const threshold = parseInt(thresholdInput.value, 10);
  const { diffCount, totalPixels } = compareImages(img1, img2, threshold);

  const pct = ((diffCount / totalPixels) * 100).toFixed(2);
  diffStats.textContent = `${diffCount.toLocaleString()} of ${totalPixels.toLocaleString()} pixels differ (${pct}%)`;

  resultSection.hidden = false;
  resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ── Tabs ──────────────────────────────────────────────────────────────────────

tabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    tabs.forEach((t) => {
      t.classList.remove('active');
      t.setAttribute('aria-selected', 'false');
    });
    tab.classList.add('active');
    tab.setAttribute('aria-selected', 'true');

    const target = tab.dataset.target;
    diffCanvas.classList.toggle('hidden', target !== 'diff-view');
    overlayCanvas.classList.toggle('hidden', target !== 'overlay-view');
  });
});

// ── Download ──────────────────────────────────────────────────────────────────

downloadBtn.addEventListener('click', () => {
  const activeCanvas = overlayCanvas.classList.contains('hidden') ? diffCanvas : overlayCanvas;
  const link = document.createElement('a');
  link.download = 'photo-diff.png';
  link.href = activeCanvas.toDataURL('image/png');
  link.click();
});

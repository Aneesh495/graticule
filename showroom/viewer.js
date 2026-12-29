/**
 * Graticule Interactive Showroom Controller
 * Orchestrates projection gallery switching, layer toggling, HUD coordinate tracking,
 * and vector visualization rendering without client-side geospatial dependencies.
 */

(function () {
  'use strict';

  let currentProjection = null;
  let selectionVersion = 0;
  let projectionsManifest = [];
  const activeLayers = {
    wireframe: true,
    landmasses: true,
    flightRoutes: true,
  };

  const elements = {
    heroCanvas: document.getElementById('hero-canvas'),
    projTitle: document.getElementById('active-proj-title'),
    projFamily: document.getElementById('active-proj-family'),
    aspectTag: document.getElementById('active-aspect-tag'),
    reticleHud: document.getElementById('reticle-hud'),
    galleryGrid: document.getElementById('gallery-grid'),
    telemetryLog: document.getElementById('telemetry-log'),
    receiptStatus: document.getElementById('build-receipt-status'),
    buildVersion: document.getElementById('build-version'),
    buildAssertions: document.getElementById('build-assertions'),
    buildCompiler: document.getElementById('build-compiler'),
    manifestCount: document.getElementById('manifest-count'),
    galleryCount: document.getElementById('gallery-count'),
    btnWireframe: document.getElementById('btn-toggle-wireframe'),
    btnLand: document.getElementById('btn-toggle-land'),
    btnRoutes: document.getElementById('btn-toggle-routes'),
  };

  function appendLog(message) {
    if (!elements.telemetryLog) return;
    const now = new Date();
    const timeStr = now.toTimeString().split(' ')[0] + '.' + String(now.getMilliseconds()).padStart(3, '0');
    const entry = document.createElement('div');
    entry.className = 'log-entry';
    entry.innerHTML = `<span class="log-time">[${timeStr}]</span> <span class="log-msg">${message}</span>`;
    elements.telemetryLog.appendChild(entry);
    elements.telemetryLog.scrollTop = elements.telemetryLog.scrollHeight;
  }

  async function loadManifest() {
    try {
      const res = await fetch('assets/projections/index.json');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      projectionsManifest = await res.json();
      const count = projectionsManifest.length + ' Models';
      if (elements.manifestCount) elements.manifestCount.textContent = count;
      if (elements.galleryCount) elements.galleryCount.textContent = count;
      renderGallery();
      if (projectionsManifest.length > 0) {
        selectProjection(projectionsManifest[0].id);
      }
      appendLog(`Loaded manifest with ${projectionsManifest.length} pure-Sass projections`);
    } catch (err) {
      appendLog(`Failed to load manifest: ${err.message}`);
    }
  }

  async function loadBuildReceipt() {
    if (!elements.receiptStatus) return;
    try {
      const response = await fetch('assets/compiler-receipt.json');
      if (!response.ok) throw new Error('receipt unavailable');
      const receipt = await response.json();
      if (receipt.schema !== 'graticule-showroom-build-v1' ||
          !Number.isSafeInteger(receipt.assertions?.count) || receipt.assertions.count <= 0 ||
          !Number.isSafeInteger(receipt.assertions?.suites) || receipt.assertions.suites <= 0 ||
          typeof receipt.version !== 'string' || typeof receipt.compiler?.version !== 'string' ||
          !/^[a-f0-9]{64}$/.test(receipt.stylesheet?.sha256 || '') ||
          !Array.isArray(receipt.profiles) || !Array.isArray(receipt.ohlc?.rows)) {
        throw new Error('invalid receipt');
      }
      if (elements.buildVersion) elements.buildVersion.textContent = 'v' + receipt.version;
      if (elements.buildAssertions) elements.buildAssertions.textContent = receipt.assertions.count + ' Sass assertions';
      if (elements.buildCompiler) elements.buildCompiler.textContent = 'Sass ' + receipt.compiler.version;
      elements.receiptStatus.textContent = receipt.assertions.suites + ' native suites; ' +
        receipt.profiles.length + ' density profiles; ' + receipt.ohlc.rows.length +
        ' synthetic OHLC rows. Stylesheet SHA-256: ' + receipt.stylesheet.sha256.slice(0, 12) +
        '… (full digest in JSON). Generated at build, not rerun in the browser.';
      appendLog('Loaded compile-time evidence receipt');
    } catch (_) {
      elements.receiptStatus.textContent = 'Build receipt unavailable. No assertion count is claimed.';
      appendLog('Compiler receipt could not be loaded');
    }
  }

  function renderGallery() {
    if (!elements.galleryGrid) return;
    elements.galleryGrid.innerHTML = '';

    projectionsManifest.forEach((p) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.setAttribute('aria-pressed', String(currentProjection === p.id));
      card.className = `proj-card ${currentProjection === p.id ? 'active' : ''}`;
      card.dataset.id = p.id;

      card.innerHTML = `
        <span class="card-preview">
          <img src="${p.file}" alt="" loading="lazy" />
        </span>
        <span class="card-info">
          <span class="card-name">${p.name}</span>
          <span class="card-family">${p.family}</span>
        </span>
      `;

      card.addEventListener('click', () => {
        selectProjection(p.id);
      });

      elements.galleryGrid.appendChild(card);
    });
  }

  async function selectProjection(projId) {
    const proj = projectionsManifest.find((p) => p.id === projId);
    if (!proj) return;

    currentProjection = projId;
    const version = ++selectionVersion;

    // Update active card class
    document.querySelectorAll('.proj-card').forEach((card) => {
      const selected = card.dataset.id === projId;
      card.setAttribute('aria-pressed', String(selected));
      if (selected) {
        card.classList.add('active');
      } else {
        card.classList.remove('active');
      }
    });

    // Update header labels
    if (elements.projTitle) elements.projTitle.textContent = proj.name;
    if (elements.projFamily) elements.projFamily.textContent = proj.family;
    if (elements.aspectTag) elements.aspectTag.textContent = `Aspect: ${proj.aspect}:1`;

    // Fetch and inject SVG
    try {
      const res = await fetch(proj.file);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const svgText = await res.text();
      if (version !== selectionVersion) return;
      elements.heroCanvas.innerHTML = svgText;

      applyLayerVisibility();
      bindCoordinateTracking();
      appendLog(`Active projection: ${proj.name} (${proj.family})`);
    } catch (err) {
      if (version !== selectionVersion) return;
      elements.heroCanvas.textContent = `Could not load ${proj.name}.`;
      appendLog(`Error loading SVG for ${proj.id}: ${err.message}`);
    }
  }

  function applyLayerVisibility() {
    const svg = elements.heroCanvas.querySelector('svg');
    if (!svg) return;

    const wireframe = svg.querySelector('#graticule-wireframe');
    const land = svg.querySelector('#landmasses');
    const routes = svg.querySelector('#flight-routes');

    if (wireframe) wireframe.style.display = activeLayers.wireframe ? 'inline' : 'none';
    if (land) land.style.display = activeLayers.landmasses ? 'inline' : 'none';
    if (routes) routes.style.display = activeLayers.flightRoutes ? 'inline' : 'none';

    if (elements.btnWireframe) {
      elements.btnWireframe.classList.toggle('active', activeLayers.wireframe);
    }
    if (elements.btnLand) {
      elements.btnLand.classList.toggle('active', activeLayers.landmasses);
    }
    if (elements.btnRoutes) {
      elements.btnRoutes.classList.toggle('active', activeLayers.flightRoutes);
    }
  }

  function bindCoordinateTracking() {
    const svg = elements.heroCanvas.querySelector('svg');
    if (!svg || !elements.reticleHud) return;

    svg.addEventListener('mousemove', (e) => {
      const rect = svg.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / rect.width;
      const relY = (e.clientY - rect.top) / rect.height;

      // Approximate world coordinate mapping from normalized position
      const approxLon = (-180 + relX * 360).toFixed(1);
      const approxLat = (90 - relY * 180).toFixed(1);

      elements.reticleHud.textContent = `LON: ${approxLon}° | LAT: ${approxLat}° | VIEWPORT: ${(relX * 100).toFixed(0)}%, ${(relY * 100).toFixed(0)}%`;
    });

    svg.addEventListener('mouseleave', () => {
      elements.reticleHud.textContent = 'LON: -- | LAT: -- | VIEWPORT: STANDBY';
    });
  }

  function bindEventHandlers() {
    if (elements.btnWireframe) {
      elements.btnWireframe.addEventListener('click', () => {
        activeLayers.wireframe = !activeLayers.wireframe;
        applyLayerVisibility();
        appendLog(`Toggled graticule wireframe: ${activeLayers.wireframe ? 'ON' : 'OFF'}`);
      });
    }

    if (elements.btnLand) {
      elements.btnLand.addEventListener('click', () => {
        activeLayers.landmasses = !activeLayers.landmasses;
        applyLayerVisibility();
        appendLog(`Toggled landmasses: ${activeLayers.landmasses ? 'ON' : 'OFF'}`);
      });
    }

    if (elements.btnRoutes) {
      elements.btnRoutes.addEventListener('click', () => {
        activeLayers.flightRoutes = !activeLayers.flightRoutes;
        applyLayerVisibility();
        appendLog(`Toggled flight routes: ${activeLayers.flightRoutes ? 'ON' : 'OFF'}`);
      });
    }
  }

  // Initialize on DOM load
  document.addEventListener('DOMContentLoaded', () => {
    bindEventHandlers();
    // SVG path attributes provide a fallback for engines without CSS d.
    // The complete path is compiled by Sass; no browser-side geometry math.
    document.querySelectorAll('[data-native-density]').forEach(path => {
      const geometry = getComputedStyle(path).getPropertyValue('--native-path').trim();
      if (geometry.startsWith('M ')) path.setAttribute('d', geometry);
    });
    document.querySelectorAll('[data-native-geometry]').forEach(path => {
      const geometry = getComputedStyle(path).getPropertyValue('--native-' + path.dataset.nativeGeometry).trim();
      if (geometry.startsWith('M ')) path.setAttribute('d', geometry);
    });
    document.querySelectorAll('[data-native-summary]').forEach(label => {
      const summary = getComputedStyle(label).getPropertyValue('--native-summary').trim();
      if (summary.startsWith('"') && summary.endsWith('"')) label.textContent = summary.slice(1, -1);
    });
    loadManifest();
    loadBuildReceipt();
  });
})();

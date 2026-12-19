/**
 * LinePosParticles.js (LPparticles.js)
 * Particle network with connecting lines.
 *
 * API:
 *   LPparticles.apply(selector, options)  // create/replace instance(s)
 *   LPparticles.stop(selector)            // stop animation
 *   LPparticles.start(selector)           // resume animation
 *   LPparticles.get(selector)             // get first instance
 *
 * Options:
 *   color         - particle & line color.
 *                   Accepts '#00ffcc', 'rgb(0,255,204)', '0,255,204', 'rgba(...)',
 *                   or the special value 'rainbow' to enable rainbow mode.
 *   rainbowSpeed  - rainbow color rotation speed, in full cycles per second
 *                   (only used when color === 'rainbow'). Default 0.2 (~5s per cycle).
 *   minParticles  - minimum particle count          (default 25)
 *   maxParticles  - maximum particle count          (default 220)
 *   maxDistance   - max connection distance in px   (default 130)
 *   speed         - particle speed multiplier       (default 0.32)
 *   stopped       - start in stopped state          (default false)
 */
(function (global) {
    'use strict';

    // WeakMap: canvas element -> ParticleNetwork instance
    const instances = new WeakMap();

    // Rainbow palette — 6 colors cycling infinitely (wraps last -> first).
    const RAINBOW_COLORS = [
        [255,   0,   0],   // #ff0000
        [255, 128,   0],   // #ff8000
        [255, 255,   0],   // #ffff00
        [  0, 255,   0],   // #00ff00
        [  0, 128, 255],   // #0080ff
        [128,   0, 255]    // #8000ff
    ];

    /** Normalize any color format to "r, g, b" (for use inside rgba(...)). */
    function parseColor(color) {
        if (!color) return '255, 255, 255';
        const str = String(color).trim();

        if (/^\d+\s*,\s*\d+\s*,\s*\d+$/.test(str)) return str;

        let hex = null;
        if (str.startsWith('#')) hex = str.slice(1);
        else if (/^[0-9a-fA-F]{3}$/.test(str) || /^[0-9a-fA-F]{6}$/.test(str)) hex = str;

        if (hex) {
            if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
            if (hex.length === 6) {
                const r = parseInt(hex.slice(0, 2), 16);
                const g = parseInt(hex.slice(2, 4), 16);
                const b = parseInt(hex.slice(4, 6), 16);
                if (!isNaN(r) && !isNaN(g) && !isNaN(b)) return `${r}, ${g}, ${b}`;
            }
        }

        const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
        if (m) return `${m[1]}, ${m[2]}, ${m[3]}`;

        return '255, 255, 255';
    }

    /** Linear interpolation between two [r,g,b] colors. */
    function lerpColor(a, b, t) {
        return [
            Math.round(a[0] + (b[0] - a[0]) * t),
            Math.round(a[1] + (b[1] - a[1]) * t),
            Math.round(a[2] + (b[2] - a[2]) * t)
        ];
    }

    /** Resolve selector / element / NodeList / array -> array of Elements. */
    function resolveElements(selector) {
        if (typeof selector === 'string') {
            return Array.from(document.querySelectorAll(selector));
        }
        if (selector instanceof Element) return [selector];
        if (selector && typeof selector.length === 'number') {
            return Array.from(selector);
        }
        return [];
    }

    class ParticleNetwork {
        constructor(canvas, options = {}) {
            this.canvas = canvas;
            this.ctx = canvas.getContext('2d');

            // ---- color / rainbow ----
            const colorOpt = (options.color == null) ? null : String(options.color).trim();
            this.rainbow = colorOpt !== null && colorOpt.toLowerCase() === 'rainbow';

            if (this.rainbow) {
                this.rainbowSpeed = (options.rainbowSpeed != null) ? Number(options.rainbowSpeed) : 0.2;
                this.rainbowPos = 0;               // 0..1, full cycle
                this.rainbowColor = '255, 0, 0';   // current interpolated rgb string
                this._lastTime = null;
                this.currentColor = this.rainbowColor;
            } else {
                this.rainbowSpeed = 0;
                this.rainbowPos = 0;
                this.currentColor = parseColor(options.color);
            }

            // ---- other options ----
            this.minParticles = (options.minParticles != null) ? options.minParticles : 25;
            this.maxParticles = (options.maxParticles != null) ? options.maxParticles : 220;
            this.maxDistance  = (options.maxDistance  != null) ? options.maxDistance  : 130;
            this.speed        = (options.speed        != null) ? options.speed        : 0.32;
            this.stopped      = !!options.stopped;

            // ---- density reference ----
            this.refParticleCount = 110;
            this.refArea = 1920 * 1080;
            this.density = this.refParticleCount / this.refArea;

            // ---- state ----
            this.particles = [];
            this.width = 0;
            this.height = 0;
            this.particleCount = this.minParticles;
            this.resizeTimer = null;
            this.rafId = null;
            this.destroyed = false;

            this._onResize = () => this.onResize();

            this.init();
        }

        init() {
            this.resize();
            this.createParticles();
            window.addEventListener('resize', this._onResize);
            if (!this.stopped) this.animate();
        }

        // ---- public control ----

        stop() {
            this.stopped = true;
            this._lastTime = null; // reset rainbow timer for clean restart
            if (this.rafId !== null) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
        }

        start() {
            if (this.destroyed || !this.stopped) return;
            this.stopped = false;
            this.animate();
        }

        // ---- internals ----

        /** Internal cleanup — not exposed in the public API. */
        _cleanup() {
            if (this.destroyed) return;
            this.destroyed = true;
            this.stop();
            window.removeEventListener('resize', this._onResize);
            clearTimeout(this.resizeTimer);
        }

        /** Update this.rainbowColor from this.rainbowPos (0..1). */
        _updateRainbowColor() {
            const n = RAINBOW_COLORS.length;
            const scaled = this.rainbowPos * n;
            const idx = Math.floor(scaled) % n;
            const nextIdx = (idx + 1) % n;
            const t = scaled - Math.floor(scaled);

            const c = lerpColor(RAINBOW_COLORS[idx], RAINBOW_COLORS[nextIdx], t);
            this.rainbowColor = `${c[0]}, ${c[1]}, ${c[2]}`;
            this.currentColor = this.rainbowColor;
        }

        onResize() {
            clearTimeout(this.resizeTimer);
            this.resizeTimer = setTimeout(() => {
                if (this.destroyed) return;
                this.resize();
                this.createParticles();
            }, 150);
        }

        resize() {
            const dpr = Math.min(window.devicePixelRatio || 1, 2);

            let w = this.canvas.clientWidth;
            let h = this.canvas.clientHeight;

            if (!w || !h) {
                const parent = this.canvas.parentElement;
                if (parent) {
                    w = parent.clientWidth;
                    h = parent.clientHeight;
                }
            }
            if (!w || !h) {
                w = window.innerWidth;
                h = window.innerHeight;
            }

            this.width = w;
            this.height = h;

            this.canvas.width  = Math.floor(w * dpr);
            this.canvas.height = Math.floor(h * dpr);

            this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

            this.particleCount = this.getParticleCount(w, h);
        }

        getParticleCount(w = this.width, h = this.height) {
            const area = w * h;
            const raw = Math.round(area * this.density);
            return Math.max(this.minParticles, Math.min(this.maxParticles, raw));
        }

        createParticles() {
            this.particles = [];
            for (let i = 0; i < this.particleCount; i++) {
                this.particles.push({
                    x: Math.random() * this.width,
                    y: Math.random() * this.height,
                    speedX: (Math.random() - 0.5) * this.speed,
                    speedY: (Math.random() - 0.5) * this.speed,
                    size: Math.random() * 1.3 + 0.35,
                    alpha: Math.random() * 0.35 + 0.25
                });
            }
        }

        animate() {
            if (this.stopped || this.destroyed) {
                this.rafId = null;
                return;
            }

            // ---- rainbow color update (time-based) ----
            if (this.rainbow) {
                const now = performance.now();
                if (this._lastTime == null) this._lastTime = now;
                let dt = (now - this._lastTime) / 1000;
                if (dt > 0.1) dt = 0.1; // clamp on tab-switch / long pauses
                this._lastTime = now;

                this.rainbowPos = (this.rainbowPos + this.rainbowSpeed * dt) % 1;
                if (this.rainbowPos < 0) this.rainbowPos += 1; // safety for negative speeds
                this._updateRainbowColor();
            }

            this.ctx.clearRect(0, 0, this.width, this.height);

            const c = this.currentColor;
            const particles = this.particles;
            const len = particles.length;
            const maxD = this.maxDistance;
            const maxDSq = maxD * maxD;

            // ---- lines ----
            for (let i = 0; i < len; i++) {
                const p1 = particles[i];
                for (let j = i + 1; j < len; j++) {
                    const p2 = particles[j];
                    const dx = p1.x - p2.x;
                    const dy = p1.y - p2.y;
                    const dSq = dx * dx + dy * dy;

                    if (dSq < maxDSq) {
                        const distance = Math.sqrt(dSq);
                        const alpha = (1 - distance / maxD) * 0.09;
                        this.ctx.strokeStyle = `rgba(${c}, ${alpha})`;
                        this.ctx.lineWidth = 1;
                        this.ctx.beginPath();
                        this.ctx.moveTo(p1.x, p1.y);
                        this.ctx.lineTo(p2.x, p2.y);
                        this.ctx.stroke();
                    }
                }
            }

            // ---- particles ----
            for (let i = 0; i < len; i++) {
                const p = particles[i];
                p.x += p.speedX;
                p.y += p.speedY;
                if (p.x < 0 || p.x > this.width)  p.speedX *= -1;
                if (p.y < 0 || p.y > this.height) p.speedY *= -1;

                this.ctx.fillStyle = `rgba(${c}, ${p.alpha})`;
                this.ctx.beginPath();
                this.ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                this.ctx.fill();
            }

            this.rafId = requestAnimationFrame(() => this.animate());
        }
    }

    // ---- public library object ----
    const LPparticles = {
        apply(selector, options = {}) {
            const results = [];
            resolveElements(selector).forEach(canvas => {
                if (!(canvas instanceof HTMLCanvasElement)) return;

                const existing = instances.get(canvas);
                if (existing) existing._cleanup();

                const instance = new ParticleNetwork(canvas, options);
                instances.set(canvas, instance);
                results.push(instance);
            });
            return results;
        },

        stop(selector) {
            resolveElements(selector).forEach(canvas => {
                const inst = instances.get(canvas);
                if (inst) inst.stop();
            });
        },

        start(selector) {
            resolveElements(selector).forEach(canvas => {
                const inst = instances.get(canvas);
                if (inst) inst.start();
            });
        },

        get(selector) {
            const canvases = resolveElements(selector);
            return canvases.length ? (instances.get(canvases[0]) || null) : null;
        }
    };

    global.LPparticles = LPparticles;
    global.LinePosParticles = LPparticles;

})(window);

class Game {
    constructor(canvasId) {
        this.canvas = document.getElementById(canvasId);
        this.ctx = this.canvas.getContext('2d');

        this.canvas.width = 960;
        this.canvas.height = 540;

        this.renderer = new LevelRenderer(this.canvas);
        this.renderer.hideCrushers = true;
        this.renderer.hideObjectTiles = true;
        this.renderer.objsProvider = () => (this.playerState ? this.playerState.OBJ : null);
        this.renderer.collectProvider = () => this.playerState;
        this.levelData = null;
        this.physics = null;
        this.playerState = null;

        this.camera = { x: 0, y: 0, zoom: 1.25};
        this.keys = {};
        this.tick = 0;
        this.gameState = "LOADING";

        this.profiler = new PerformanceMonitor();
        this.sounds = (typeof SoundPlayer !== 'undefined') ? new SoundPlayer() : null;

        this.assetsLoadedCount = 0;
        this.totalAssets = 205;

        this.intervalId = null;
        this.fps = 30;

        this.decodedReplayCode = null;

        window.addEventListener('keydown', e => {
            this.keys[e.code] = true;
        });
        window.addEventListener('keyup', e => {
            this.keys[e.code] = false;
        });
    }

    init(levelCode, replayCode) {
        this.gameState = "LOADING";
        this.assetsLoadedCount = 0;
        this.tick = 0;
        this.camera = { x: 0, y: 0, zoom: 1.25 };
        this.decodedReplayCode = (replayCode && replayCode.trim()) ? decodeReplayCode(replayCode.trim()) : null;
        if (replayCode && replayCode.trim()) AppelPhysics.setEyeSpin(AppelPhysics.parseEyeSpin(decodeReplaySlot(replayCode.trim())));

        this.levelData = LevelRenderer.getDataFromCode(levelCode);

        this.physics = new AppelPhysics(
            this.levelData.map,
            this.levelData.rotations,
            this.levelData.MAP_DATA,
            this.levelData.size_x
        );

        this.playerState = this.physics.createDefaultGameState(this.physics.spawnOBJ(this.levelData));


        if (this.physics.touching && this.physics.touching.loadPromise) {
            this.physics.touching.loadPromise.then(() => {
                this.assetsLoadedCount++;
            });
        } else {
            this.assetsLoadedCount++;
        }

        this.renderer.loadAssets(() => {
            this.assetsLoadedCount++;
        });

        let lastFrameTime = performance.now();

        if (this.intervalId !== null) {
            clearInterval(this.intervalId);
        }

        this.intervalId = setInterval(() => {
            const now = performance.now();
            const delta = now - lastFrameTime;
            if (delta >= 1000 / this.fps - 1) {
                lastFrameTime = now;

                if (this.gameState === "LOADING") {
                    this.checkLoadStatus();
                    this.drawLoadingScreen();
                } else {
                    this.gameLoop();
                }
            }
        }, 1);
    }

    setFPS(fps) {
        const value = Number(fps);
        if (!Number.isFinite(value) || value < 1 || value > 240) return false;
        this.fps = value;
        return true;
    }

    checkLoadStatus() {
        if (this.assetsLoadedCount >= this.totalAssets) {
            this.gameState = "PLAY";
            console.log("All assets loaded. Starting game.");
        }
    }

    drawLoadingScreen() {
        this.ctx.fillStyle = "#111";
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        const width = 300;
        const height = 20;
        const x = (this.canvas.width - width) / 2;
        const y = (this.canvas.height - height) / 2;

        const progress = Math.min(1, this.assetsLoadedCount / this.totalAssets);

        this.ctx.strokeStyle = "#FFF";
        this.ctx.lineWidth = 2;
        this.ctx.strokeRect(x, y, width, height);

        this.ctx.fillStyle = "#0077ff";
        this.ctx.fillRect(x + 2, y + 2, (width - 4) * progress, height - 4);

        this.ctx.fillStyle = "#FFF";
        this.ctx.font = "16px Arial";
        this.ctx.textAlign = "center";
        this.ctx.fillText(`Loading... ${Math.floor(progress * 100)}%`, this.canvas.width / 2, y - 10);
    }

    getInputKeys() {
        if (this.gameState === "WIN") {return ""}
        let keys = '';


        if (this.decodedReplayCode) {
            keys = this.decodedReplayCode[this.tick] || '';
        }

        if (this.keys['KeyD'] || this.keys['ArrowRight'] || this.keys['KeyL']) {
            keys += 'D';
        }
        if (this.keys['KeyA'] || this.keys['ArrowLeft'] || this.keys['KeyJ']) {
            keys += 'A';
        }
        if (this.keys['KeyS'] || this.keys['ArrowDown'] || this.keys['KeyK'] || this.keys['KeyX']) {
            keys += 'S';
        }
        if (this.keys['KeyW'] || this.keys['ArrowUp'] || this.keys['KeyI'] || this.keys['Space'] || this.keys["KeyZ"]) {
            keys += 'W';
        }

        return keys;
    }

    update() {
        if (!this.physics || !this.playerState) return;

        const inputKeys = this.getInputKeys();

        this.playerState = this.physics.tick(this.playerState, inputKeys);
        this.physics.drainParticles();
        if (this.sounds) this.sounds.flush(this.physics);

        const targetCameraX = this.playerState.PLAYER_X
        const targetCameraY = this.playerState.PLAYER_Y;

        this.camera.x += (targetCameraX - this.camera.x) * 0.2;
        this.camera.y += ((targetCameraY - this.camera.y) + 8) * 0.2;

        if (this.playerState.PLAYER_DEATH) {
            console.log("Player died!");
            this.playerState = this.physics.beginExplosion(this.playerState);
            if (this.sounds) this.sounds.flush(this.physics);
        }

        if (this.physics.isFlagAt(this.playerState.PLAYER_X, this.playerState.PLAYER_Y)) {
            console.log("Player won!");
            this.gameState = "WIN";
        }
    }

    drawEntities() {
        if (!this.playerState) return;

        if (this.playerState.EXPLODE) return;
        const inv = Number(this.playerState.PLAYER_INV) || 0;
        if (inv > 0 && (inv % 7) > 2) return;

        const playerPos = {
            x: this.playerState.PLAYER_X,
            y: this.playerState.PLAYER_Y,
            angle: this.playerState.direction,
            crouched: this.playerState.player_state === 2,
            onWall: this.playerState.player_wall != null,
            dir: this.playerState.PLAYER_DIR
        };

        this.renderer.renderPlayer(playerPos, this.camera);
    }

    debugKillZones() {
        const step = 2;
        this.ctx.fillStyle = "rgba(255, 0, 0, 0.5)";

        for (let x = 0; x < this.canvas.width; x += step) {
            for (let y = 0; y < this.canvas.height; y += step) {
                const worldX = (x - this.canvas.width / 2) / this.camera.zoom + this.camera.x;
                const worldY = this.camera.y - (y - this.canvas.height / 2) / this.camera.zoom;

                const tx = Math.floor(worldX / 60);
                const ty = Math.floor(worldY / 60);
                const idx = tx + ty * this.physics.LSX;

                if (idx >= 0 && idx < this.physics.MAP.length) {

                    if (this.physics.touching.is_player_touching_spike_at(worldX, worldY, this.playerState, this.physics)) {

                        this.ctx.fillRect(x, y, step, step);
                    }
                }
            }
        }
    }

    gameLoop() {
        this.profiler.start('Total Frame');
        this.profiler.tick();

        this.profiler.start('Physics');
        this.update();
        this.profiler.end('Physics');

        if (this.levelData) {
            this.profiler.start('Render: Level');
            this.renderer.render(this.levelData, this.camera);
            this.profiler.end('Render: Level');
        }

        this.profiler.start('Render: Player');
        this.drawEntities();
        this.profiler.end('Render: Player');

        this.tick += 1;


        this.profiler.draw(this.ctx);

        this.profiler.end('Total Frame');
    }
}
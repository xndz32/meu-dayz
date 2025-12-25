// --- SISTEMA DE ÁUDIO (Vento Procedural) ---
class AudioSys {
    constructor() {
        this.ctx = null;
        this.windNode = null;
        this.gainNode = null;
    }

    init() {
        if(this.ctx) return;
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioContext();
        
        // Criar ruído rosa (Pink Noise) para o vento
        const bufferSize = this.ctx.sampleRate * 2; 
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        let lastOut = 0;
        for (let i = 0; i < bufferSize; i++) {
            let white = Math.random() * 2 - 1;
            data[i] = (lastOut + (0.02 * white)) / 1.02;
            lastOut = data[i];
            data[i] *= 3.5; 
        }
        
        this.windNode = this.ctx.createBufferSource();
        this.windNode.buffer = buffer;
        this.windNode.loop = true;

        // Filtro Lowpass para abafar
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 400;

        this.gainNode = this.ctx.createGain();
        this.gainNode.gain.value = 0.15; // Volume base

        this.windNode.connect(filter);
        filter.connect(this.gainNode);
        this.gainNode.connect(this.ctx.destination);
        this.windNode.start(0);

        // Modulação do vento
        setInterval(() => {
            if(this.ctx.state === 'running') {
                const time = this.ctx.currentTime;
                // Oscila volume e frequencia para parecer rajadas
                this.gainNode.gain.setTargetAtTime(0.1 + Math.random()*0.1, time, 2);
                filter.frequency.setTargetAtTime(300 + Math.random()*300, time, 3);
            }
        }, 4000);
    }
}
const audioSys = new AudioSys();

// --- CONFIGURAÇÃO BÁSICA ---
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const dpr = window.devicePixelRatio || 1;

function resize() {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.scale(dpr, dpr);
}
window.addEventListener('resize', resize);
resize();

// --- CONSTANTES & DEFINIÇÕES ---
const TILE_SIZE = 40;
const MAP_W = 50; 
const MAP_H = 50;

const TILES = { GRASS: 0, FLOOR: 1, WALL: 2, TREE: 3 };

// Tipos de Loot (ID -> Dados)
const ITEMS = {
    'bandage': { name: 'Bandagem', color: '#fff', type: 'use', heal: 30, symbol: '+' },
    'canned': { name: 'Feijão', color: '#795548', type: 'use', heal: 15, symbol: '🥫' },
    'ammo': { name: 'Munição', color: '#ffeb3b', type: 'ammo', amount: 15, symbol: '▮' },
    'vest': { name: 'Colete Kevlar', color: '#1565c0', type: 'equip', armor: 50, symbol: '🛡️' },
    'glock': { name: 'Glock 17', color: '#90a4ae', type: 'weapon', symbol: '🔫', wpnId: 'glock' },
    'ak47': { name: 'AK-47', color: '#8d6e63', type: 'weapon', symbol: '︻' , wpnId: 'ak47'},
    'shotgun': { name: 'M3 Shotgun', color: '#5d4037', type: 'weapon', symbol: '══', wpnId: 'shotgun' },
    'mosin': { name: 'Mosin Sniper', color: '#3e2723', type: 'weapon', symbol: '╾─', wpnId: 'mosin' }
};

const WEAPONS = {
    glock: { name: "Glock 17", damage: 20, rate: 15, clip: 12, maxClip: 12, reload: 60, spread: 0.1, count: 1, range: 400 },
    ak47: { name: "AK-47", damage: 35, rate: 7, clip: 30, maxClip: 30, reload: 90, spread: 0.15, count: 1, range: 600 },
    shotgun: { name: "M3 Shotgun", damage: 18, rate: 45, clip: 6, maxClip: 6, reload: 100, spread: 0.3, count: 6, range: 250 }, // count = balas por tiro
    mosin: { name: "Mosin Nagant", damage: 95, rate: 70, clip: 5, maxClip: 5, reload: 120, spread: 0.02, count: 1, range: 800 }
};

// --- ESTADO DO JOGO ---
let gameState = 'MENU'; // MENU, PLAY, INVENTORY, DEAD
let map = [];
let keys = {};
let camX = 0, camY = 0;
let bullets = [];
let particles = [];
let loots = [];
let zombies = [];
let inventoryOpen = false;

const player = {
    x: 0, y: 0,
    hp: 100, maxHp: 100,
    armor: 0, maxArmor: 50,
    speed: 4,
    angle: 0,
    inventory: [], // Array de strings (ids dos items)
    maxSlots: 8,
    weapon: null,
    ammoReserve: 0
};

// --- FUNÇÕES PRINCIPAIS ---

function startGame() {
    audioSys.init();
    document.getElementById('main-menu').style.display = 'none';
    document.getElementById('ui-layer').style.display = 'block';
    
    // Resetar
    initLevel();
    player.hp = 100;
    player.inventory = ['bandage', 'canned']; // Itens iniciais
    player.weapon = null;
    player.ammoReserve = 0;
    
    gameState = 'PLAY';
    loop();
}

function initLevel() {
    // Gerar Mapa
    for(let y=0; y<MAP_H; y++) {
        map[y] = [];
        for(let x=0; x<MAP_W; x++) map[y][x] = Math.random() > 0.95 ? TILES.TREE : TILES.GRASS;
    }

    // Gerar Estruturas
    for(let i=0; i<15; i++) createBuilding();

    // Spawn Player
    let safe = false;
    while(!safe) {
        let px = Math.floor(Math.random()*MAP_W);
        let py = Math.floor(Math.random()*MAP_H);
        if(map[py][px] === TILES.GRASS) {
            player.x = px * TILE_SIZE + TILE_SIZE/2;
            player.y = py * TILE_SIZE + TILE_SIZE/2;
            safe = true;
        }
    }

    // Spawn Zumbis
    zombies = [];
    for(let i=0; i<50; i++) spawnZombie();
}

function createBuilding() {
    let w = 4 + Math.floor(Math.random()*5);
    let h = 4 + Math.floor(Math.random()*5);
    let x = 1 + Math.floor(Math.random()*(MAP_W - w - 2));
    let y = 1 + Math.floor(Math.random()*(MAP_H - h - 2));

    for(let ry=y; ry<y+h; ry++) {
        for(let rx=x; rx<x+w; rx++) {
            if(ry===y || ry===y+h-1 || rx===x || rx===x+w-1) {
                map[ry][rx] = (Math.random() > 0.15) ? TILES.WALL : TILES.FLOOR; // Paredes com falhas (portas)
            } else {
                map[ry][rx] = TILES.FLOOR;
                if(Math.random() < 0.1) spawnLoot(rx * TILE_SIZE + 20, ry * TILE_SIZE + 20);
            }
        }
    }
}

function spawnLoot(x, y, specificType = null) {
    let type = specificType;
    if(!type) {
        const r = Math.random();
        if(r < 0.4) type = 'ammo';
        else if(r < 0.6) type = 'canned';
        else if(r < 0.75) type = 'bandage';
        else if(r < 0.85) type = 'glock';
        else if(r < 0.92) type = 'vest';
        else if(r < 0.96) type = 'shotgun';
        else if(r < 0.98) type = 'ak47';
        else type = 'mosin';
    }
    loots.push({ x, y, id: type, data: ITEMS[type] });
}

function spawnZombie() {
    let x, y, valid = false;
    while(!valid) {
        x = Math.random() * MAP_W * TILE_SIZE;
        y = Math.random() * MAP_H * TILE_SIZE;
        if(Math.hypot(x-player.x, y-player.y) > 400 && !isWall(x,y)) valid = true;
    }
    zombies.push({ x, y, hp: 60, speed: 1.5 + Math.random(), state: 'idle', timer: 0, angle: 0 });
}

// --- GAME LOOP ---
function update() {
    if(gameState !== 'PLAY') return;

    // Movimento Player
    let dx = 0, dy = 0;
    if(keys['w']) dy = -1;
    if(keys['s']) dy = 1;
    if(keys['a']) dx = -1;
    if(keys['d']) dx = 1;

    if(dx!==0 || dy!==0) {
        let angleMove = Math.atan2(dy, dx);
        let nx = player.x + Math.cos(angleMove) * player.speed;
        let ny = player.y + Math.sin(angleMove) * player.speed;
        
        // Colisão circular simples
        if(!isWall(nx, player.y)) player.x = nx;
        if(!isWall(player.x, ny)) player.y = ny;
        
        if(!keys['shoot']) player.angle = angleMove;
    }

    // Câmera
    camX += (player.x - window.innerWidth/2/dpr - camX) * 0.1;
    camY += (player.y - window.innerHeight/2/dpr - camY) * 0.1;

    // Arma
    if(player.weapon) {
        if(player.weapon.cd > 0) player.weapon.cd--;
        if(player.weapon.reloading > 0) {
            player.weapon.reloading--;
            if(player.weapon.reloading <= 0) { 
                let need = player.weapon.stats.maxClip - player.weapon.clip;
                let take = Math.min(need, player.ammoReserve);
                player.weapon.clip += take;
                player.ammoReserve -= take;
                notify("ARMA CARREGADA");
            }
        }
        
        if(keys['shoot'] && player.weapon.cd === 0 && player.weapon.reloading === 0) {
            if(player.weapon.clip > 0) shoot();
            else { notify("SEM MUNIÇÃO (R)"); keys['shoot'] = false; }
        }
    }

    // Projéteis
    updateBullets();

    // Zumbis
    updateZombies();

    // Loot Pickup
    for(let i=loots.length-1; i>=0; i--) {
        let l = loots[i];
        if(Math.hypot(player.x-l.x, player.y-l.y) < 25) {
            if(pickUp(l.id)) loots.splice(i, 1);
        }
    }
    
    updateUI();
}

function updateBullets() {
    for(let i=bullets.length-1; i>=0; i--) {
        let b = bullets[i];
        b.x += Math.cos(b.angle) * 20;
        b.y += Math.sin(b.angle) * 20;
        b.dist += 20;
        
        let hit = false;
        if(isWall(b.x, b.y) || b.dist > b.range) hit = true;
        
        // Colisão Zumbi
        for(let z of zombies) {
            if(Math.hypot(b.x-z.x, b.y-z.y) < 20) {
                z.hp -= b.dmg;
                z.state = 'chase';
                blood(z.x, z.y);
                hit = true;
                if(z.hp <= 0) {
                    if(Math.random()<0.25) spawnLoot(z.x, z.y); // Drop
                    z.dead = true;
                }
                break;
            }
        }
        if(hit) bullets.splice(i,1);
    }
    zombies = zombies.filter(z => !z.dead);
}

function updateZombies() {
    for(let z of zombies) {
        let dist = Math.hypot(player.x-z.x, player.y-z.y);
        
        if(z.state === 'idle') {
            if(dist < 200) z.state = 'chase'; // Viu player
            z.timer--;
            if(z.timer <= 0) { z.angle = Math.random()*6.28; z.timer = 60 + Math.random()*60; }
            let nx = z.x + Math.cos(z.angle)*0.5;
            let ny = z.y + Math.sin(z.angle)*0.5;
            if(!isWall(nx, ny)) { z.x=nx; z.y=ny; } else z.angle += Math.PI;
        } else {
            // Perseguição
            let ang = Math.atan2(player.y-z.y, player.x-z.x);
            let nx = z.x + Math.cos(ang)*z.speed;
            let ny = z.y + Math.sin(ang)*z.speed;
            
            // Colisão simples com parede
            if(!isWall(nx, z.y)) z.x = nx;
            if(!isWall(z.x, ny)) z.y = ny;
            
            if(dist < 25) { // Ataque
                let dmg = 0.5;
                if(player.armor > 0) { player.armor -= dmg; dmg = 0.1; }
                player.hp -= dmg;
                if(player.hp <= 0) gameOver();
            }
            if(dist > 700) z.state = 'idle'; // Desistiu
        }
    }
}

function shoot() {
    player.weapon.clip--;
    player.weapon.cd = player.weapon.stats.rate;
    
    // Tiro Múltiplo (Shotgun) ou Único
    for(let i=0; i < player.weapon.stats.count; i++) {
        let spread = (Math.random()-0.5) * player.weapon.stats.spread;
        bullets.push({ 
            x: player.x, y: player.y, 
            angle: player.angle + spread, 
            dmg: player.weapon.stats.damage,
            range: player.weapon.stats.range,
            dist: 0
        });
    }
    
    // Recuo
    camX += Math.cos(player.angle)*3;
    camY += Math.sin(player.angle)*3;
}

// --- INVENTÁRIO & ITENS ---

function pickUp(id) {
    if(id === 'ammo') {
        player.ammoReserve += 20;
        notify("Munição +20");
        return true;
    }
    
    if(player.inventory.length < player.maxSlots) {
        player.inventory.push(id);
        notify("Pegou: " + ITEMS[id].name);
        return true;
    } else {
        notify("Mochila Cheia!");
        return false;
    }
}

function toggleInventory() {
    inventoryOpen = !inventoryOpen;
    const invScreen = document.getElementById('inventory-screen');
    const invGrid = document.getElementById('inv-grid');
    
    if(inventoryOpen) {
        gameState = 'INVENTORY';
        invScreen.style.display = 'flex';
        invGrid.innerHTML = '';
        
        // Renderizar slots
        player.inventory.forEach((itemId, index) => {
            let item = ITEMS[itemId];
            let div = document.createElement('div');
            div.className = 'inv-slot';
            div.innerHTML = `<div style="font-size:24px">${item.symbol}</div><div>${item.name}</div>`;
            div.onclick = () => useItem(index);
            invGrid.appendChild(div);
        });
        
        // Slots vazios
        for(let i=player.inventory.length; i<player.maxSlots; i++) {
            let div = document.createElement('div');
            div.className = 'inv-slot';
            div.style.opacity = 0.3;
            invGrid.appendChild(div);
        }

    } else {
        gameState = 'PLAY';
        invScreen.style.display = 'none';
    }
}

function useItem(index) {
    let id = player.inventory[index];
    let item = ITEMS[id];
    let consumed = false;

    if(item.type === 'use') {
        if(player.hp < 100) {
            player.hp = Math.min(100, player.hp + item.heal);
            consumed = true;
            notify("Usou " + item.name);
        } else notify("Vida Cheia");
    } 
    else if (item.type === 'equip') {
        player.armor = item.armor;
        consumed = true;
        notify("Equipou Colete");
    }
    else if (item.type === 'weapon') {
        // Trocar arma: joga a atual pro inventário (se houver), equipa a nova
        let oldWeaponId = player.weapon ? Object.keys(ITEMS).find(k => ITEMS[k].wpnId === Object.keys(WEAPONS).find(key => WEAPONS[key].name === player.weapon.stats.name)) : null;
        
        // Equipa nova
        equipWeapon(WEAPONS[item.wpnId]);
        notify("Equipou " + item.name);
        
        // Remove do inventário
        player.inventory.splice(index, 1);
        
        // Devolve a antiga pro inventário se tinha
        if(oldWeaponId) player.inventory.push(oldWeaponId);
        
        // Re-render
        toggleInventory(); 
        toggleInventory();
        return;
    }

    if(consumed) {
        player.inventory.splice(index, 1);
        toggleInventory();
        toggleInventory();
    }
}

function equipWeapon(stats) {
    player.weapon = {
        stats: stats,
        clip: stats.clip,
        cd: 0,
        reloading: 0
    };
}

// --- UTILS ---
function isWall(x, y) {
    let tx = Math.floor(x / TILE_SIZE);
    let ty = Math.floor(y / TILE_SIZE);
    if(tx < 0 || tx >= MAP_W || ty < 0 || ty >= MAP_H) return true;
    let t = map[ty][tx];
    return t === TILES.WALL || t === TILES.TREE;
}

function blood(x, y) {
    for(let i=0; i<4; i++) particles.push({x, y, vx:(Math.random()-0.5)*4, vy:(Math.random()-0.5)*4, life:15, c:'#8a0707'});
}

function notify(msg) {
    const el = document.getElementById('loot-msg');
    el.innerText = msg;
    el.style.opacity = 1;
    setTimeout(()=>el.style.opacity=0, 1500);
}

function gameOver() {
    gameState = 'DEAD';
    alert("VOCÊ MORREU! Sobreviveu por pouco tempo...");
    location.reload();
}

function toggleFullScreen() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen();
}

function updateUI() {
    document.getElementById('hp-bar').style.width = Math.max(0, player.hp) + "%";
    document.getElementById('armor-bar').style.width = (player.armor/player.maxArmor)*100 + "%";
    
    if(player.weapon) {
        document.getElementById('weapon-name').innerText = player.weapon.stats.name;
        let txt = player.weapon.reloading > 0 ? "RELOADING" : player.weapon.clip;
        document.getElementById('ammo-display').innerText = `${txt} / ${player.ammoReserve}`;
    } else {
        document.getElementById('weapon-name').innerText = "MÃOS NUAS";
        document.getElementById('ammo-display').innerText = "--";
    }
}

// --- RENDERIZAÇÃO ---
function draw() {
    if(gameState === 'MENU') return;

    // Fundo
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, canvas.width/dpr, canvas.height/dpr);
    
    ctx.save();
    ctx.translate(-Math.floor(camX), -Math.floor(camY));

    // Mapa
    let startCol = Math.floor(camX/TILE_SIZE);
    let endCol = startCol + (canvas.width/dpr/TILE_SIZE) + 2;
    let startRow = Math.floor(camY/TILE_SIZE);
    let endRow = startRow + (canvas.height/dpr/TILE_SIZE) + 2;

    for(let y=startRow; y<=endRow; y++) {
        for(let x=startCol; x<=endCol; x++) {
            if(y>=0 && y<MAP_H && x>=0 && x<MAP_W) {
                let t = map[y][x];
                if(t === TILES.GRASS) ctx.fillStyle = '#1b2615'; // Grama escura
                else if(t === TILES.FLOOR) ctx.fillStyle = '#3e3e3e'; // Chão concreto
                else if(t === TILES.WALL) ctx.fillStyle = '#111'; // Parede
                else if(t === TILES.TREE) ctx.fillStyle = '#0f190b'; // Floresta densa
                
                ctx.fillRect(x*TILE_SIZE, y*TILE_SIZE, TILE_SIZE+1, TILE_SIZE+1);
                
                // Detalhe Parede
                if(t === TILES.WALL) {
                    ctx.strokeStyle = '#333'; ctx.lineWidth = 1;
                    ctx.beginPath(); ctx.moveTo(x*TILE_SIZE, y*TILE_SIZE); ctx.lineTo((x+1)*TILE_SIZE, (y+1)*TILE_SIZE); ctx.stroke();
                }
                // Detalhe Árvore
                if(t === TILES.TREE) {
                    ctx.fillStyle = '#1a2e12';
                    ctx.beginPath(); ctx.arc(x*TILE_SIZE+20, y*TILE_SIZE+20, 15, 0, Math.PI*2); ctx.fill();
                }
            }
        }
    }

    // Loot
    for(let l of loots) {
        ctx.fillStyle = l.data.color;
        ctx.beginPath(); ctx.arc(l.x, l.y, 6, 0, Math.PI*2); ctx.fill();
        ctx.fillStyle = "white"; ctx.font = "10px Arial"; ctx.textAlign="center";
        ctx.fillText(l.data.symbol, l.x, l.y + 4);
    }

    // Zumbis
    for(let z of zombies) {
        ctx.fillStyle = z.state === 'chase' ? '#8a1c1c' : '#3e4a32';
        ctx.beginPath(); ctx.arc(z.x, z.y, 14, 0, Math.PI*2); ctx.fill();
        // Olhos
        if(z.state === 'chase') {
            ctx.fillStyle = '#f00';
            let dx = Math.cos(Math.atan2(player.y-z.y, player.x-z.x));
            let dy = Math.sin(Math.atan2(player.y-z.y, player.x-z.x));
            ctx.fillRect(z.x + dx*10, z.y + dy*10, 4, 4);
        }
    }

    // Balas
    ctx.fillStyle = '#fff000';
    for(let b of bullets) {
        ctx.beginPath(); ctx.arc(b.x, b.y, 3, 0, Math.PI*2); ctx.fill();
    }

    // Player
    ctx.save();
    ctx.translate(player.x, player.y);
    ctx.rotate(player.angle);
    
    // Mochila
    ctx.fillStyle = '#3e2723';
    ctx.fillRect(-12, -8, 8, 16);

    // Corpo
    ctx.fillStyle = '#4a6b36'; 
    ctx.beginPath(); ctx.arc(0, 0, 14, 0, Math.PI*2); ctx.fill();
    
    // Colete
    if(player.armor > 0) {
        ctx.strokeStyle = '#1565c0'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI*2); ctx.stroke();
    }

    // Arma Visual
    ctx.fillStyle = '#000';
    if(player.weapon) {
        if(player.weapon.stats.name.includes("Shotgun")) ctx.fillRect(10, -4, 28, 8);
        else if(player.weapon.stats.name.includes("Mosin")) { ctx.fillRect(10, -2, 35, 4); ctx.fillStyle='#5d4037'; ctx.fillRect(5,-2,25,4); } 
        else if(player.weapon.stats.name.includes("AK")) { ctx.fillRect(10, -3, 30, 6); ctx.fillStyle='#5d4037'; ctx.fillRect(10,-3,10,6); }
        else ctx.fillRect(10, -2, 14, 5); // Pistola
    } else {
        // Punhos
        ctx.fillStyle = '#e0c0a0';
        ctx.beginPath(); ctx.arc(12, 6, 4, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(12, -6, 4, 0, Math.PI*2); ctx.fill();
    }
    ctx.restore();

    // Partículas (Sangue)
    for(let i=particles.length-1; i>=0; i--) {
        let p = particles[i];
        p.x+=p.vx; p.y+=p.vy; p.life--;
        ctx.fillStyle = p.c;
        ctx.fillRect(p.x, p.y, 3, 3);
        if(p.life<=0) particles.splice(i,1);
    }

    ctx.restore(); // Fim Camera

    // Vinheta (Escurecer bordas)
    let grad = ctx.createRad
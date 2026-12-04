import * as THREE from 'three';
        import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
        import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
        import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
        import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'; 
        import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision';

        // Clean Database Name
const DB_NAME = "GrandTreeDB_v17_Clean"; 
        const EXPORTED_DATA = null;

        let CONFIG = {
            colors: { bg: 0x000000, champagneGold: 0xffd966, deepGreen: 0x03180a, accentRed: 0x990000 },
            particles: { count: 1500, dustCount: 2500, treeHeight: 24, treeRadius: 8 },
            snow: { count: 1500, range: 70, speed: 3.5, sizeBase: 0.12, sizeVar: 0.1 }, 
            camera: { z: 50 },
            interaction: { rotationSpeed: 1.4, grabRadius: 0.25 }
        };

        const STATE = { mode: 'TREE', focusTarget: null, focusType: 0, hand: { detected: false, x: 0, y: 0 }, rotation: { x: 0, y: 0 }, uiVisible: true, cameraVisible: false };
        let manualRotateState = { x: 0, y: 0 };
        const FONT_STYLES = { 'style1': { font: "'Ma Shan Zheng', cursive", spacing: "4px", shadow: "2px 2px 8px rgba(180,50,50,0.8)", transform: "none" }, 'style2': { font: "'Cinzel', serif", spacing: "6px", shadow: "0 0 20px rgba(255,215,0,0.5)", transform: "none" }, 'style3': { font: "'Great Vibes', cursive", spacing: "1px", shadow: "0 0 15px rgba(255,200,255,0.7)", transform: "none" }, 'style4': { font: "'Monoton', cursive", spacing: "1px", shadow: "0 0 10px #fff", transform: "none" }, 'style5': { font: "'Abril Fatface', cursive", spacing: "0px", shadow: "0 5px 15px rgba(0,0,0,0.8)", transform: "none" } };

        let db;
        function initDB() { if(EXPORTED_DATA) return Promise.resolve(null); return new Promise(r=>{const q=indexedDB.open(DB_NAME,1);q.onupgradeneeded=e=>{const d=e.target.result;if(!d.objectStoreNames.contains('photos'))d.createObjectStore('photos',{keyPath:"id"});if(!d.objectStoreNames.contains('music'))d.createObjectStore('music',{keyPath:"id"})};q.onsuccess=e=>{db=e.target.result;r(db)};q.onerror=()=>r(null)});}
        function savePhotoToDB(b){if(!db)return null;const t=db.transaction('photos',"readwrite");const i=Date.now()+Math.random().toString();t.objectStore('photos').add({id:i,data:b});return i;}
        function loadPhotosFromDB(){if(EXPORTED_DATA) return Promise.resolve(EXPORTED_DATA.photos || []); if(!db)return Promise.resolve([]); return new Promise(r=>{db.transaction('photos',"readonly").objectStore('photos').getAll().onsuccess=e=>r(e.target.result)});}
        function deletePhotoFromDB(i){if(db)db.transaction('photos',"readwrite").objectStore('photos').delete(i);}
        function clearPhotosDB(){if(db)db.transaction('photos',"readwrite").objectStore('photos').clear();}
        function saveMusicToDB(b){if(!db)return;const t=db.transaction('music',"readwrite");t.objectStore('music').put({id:'bgm',data:b});}
        function loadMusicFromDB(){if(EXPORTED_DATA && EXPORTED_DATA.music) return Promise.resolve(dataURLtoBlob(EXPORTED_DATA.music)); if(!db)return Promise.resolve(null);return new Promise(r=>{db.transaction('music',"readonly").objectStore('music').get('bgm').onsuccess=e=>r(e.target.result?e.target.result.data:null)});}
        function dataURLtoBlob(dataurl) { var arr = dataurl.split(','), mime = arr[0].match(/:(.*?);/)[1], bstr = atob(arr[1]), n = bstr.length, u8arr = new Uint8Array(n); while(n--){ u8arr[n] = bstr.charCodeAt(n); } return new Blob([u8arr], {type:mime}); }

        let scene, camera, renderer, composer, mainGroup, particleSystem=[], photoMeshGroup=new THREE.Group(), snowInstancedMesh, snowDummy=new THREE.Object3D(), snowData=[], clock=new THREE.Clock(), handLandmarker, videoElement, caneTexture, bgmAudio=new Audio(); bgmAudio.loop=true; let isMusicPlaying=false;

        async function init() {
            if (EXPORTED_DATA) {
                document.body.classList.add('exported-mode');
                CONFIG = EXPORTED_DATA.config;
                setTimeout(() => applyTextConfig(EXPORTED_DATA.text.fontKey, EXPORTED_DATA.text.line1, EXPORTED_DATA.text.line2, EXPORTED_DATA.text.size, EXPORTED_DATA.text.color), 100);
            }

            initThree(); setupEnvironment(); setupLights(); createTextures(); createParticles(); createDust(); createSnow(); createDefaultPhotos(); setupPostProcessing(); setupEvents(); animate();
            
            const loader = document.getElementById('loader');
            if(loader) { loader.style.opacity = 0; setTimeout(() => loader.remove(), 500); }

            try {
                await initDB();
                if(!EXPORTED_DATA) loadTextConfig();
                
                const ps=await loadPhotosFromDB(); 
                if(ps?.length>0){ photoMeshGroup.clear(); particleSystem=particleSystem.filter(p=>p.type!=='PHOTO'); ps.forEach(i=>createPhotoTexture(i.data, i.id)); } 
                
                const ms=await loadMusicFromDB(); 
                if(ms){ bgmAudio.src=URL.createObjectURL(ms); if(EXPORTED_DATA) { document.body.addEventListener('click', () => { if(!isMusicPlaying) toggleMusicPlay(); }, { once: true }); } updatePlayBtnUI(false); } 
            } catch(e){console.warn(e);}
            
            setCamState('idle'); // 手势识别由用户点击开启
            initDraggableTitle();
            
            setMode('TREE');
        }

        function initDraggableTitle(){const t=document.getElementById('title-container');let d=false,ox=0,oy=0;const start=e=>{const r=t.getBoundingClientRect();d=true;ox=e.clientX-r.left;oy=e.clientY-r.top;t.style.transform='none';t.style.left=r.left+'px';t.style.top=r.top+'px';};const move=e=>{if(!d)return;const w=window.innerWidth,h=window.innerHeight;t.style.left=Math.max(-30,Math.min(w-60,Math.round(e.clientX-ox)))+'px';t.style.top=Math.max(0,Math.min(h-70,Math.round(e.clientY-oy)))+'px';};t.addEventListener('pointerdown',e=>{try{t.setPointerCapture(e.pointerId)}catch(_){};start(e);});t.addEventListener('pointermove',move);['pointerup','pointercancel','pointerleave'].forEach(n=>t.addEventListener(n,()=>{d=false;}));}
        window.toggleUI=()=> { STATE.uiVisible=!STATE.uiVisible; document.getElementById('left-sidebar').classList.toggle('panel-hidden', !STATE.uiVisible); document.querySelector('.bottom-left-panel').classList.toggle('panel-hidden', !STATE.uiVisible); };
        window.toggleHandControl=async()=> {
            if (camStarting || modelStarting) return;
            if (camStream && camStream.active) {
                camStream.getTracks().forEach(t => t.stop());
                camStream = null;
                if (videoElement) videoElement.srcObject = null;
                STATE.hand.detected = false;
                setCamState('idle');
            } else if (handLandmarker) {
                await startCamera();
            } else {
                await initMediaPipe();
            }
        };
        window.toggleFullScreen=()=> { if(!document.fullscreenElement)document.documentElement.requestFullscreen();else document.exitFullscreen(); };
        function loadTextConfig() { const s=JSON.parse(localStorage.getItem('v16_text_config')); if(s){ document.getElementById('input-line1').value=s.line1||""; document.getElementById('input-line2').value=s.line2||""; document.getElementById('font-select').value=s.fontKey||"style1"; document.getElementById('slider-fontsize').value=s.size||100; document.getElementById('color-picker').value=s.color||"#fceea7"; applyTextConfig(s.fontKey,s.line1,s.line2,s.size,s.color); } else { document.getElementById('input-line1').value="Merry"; document.getElementById('input-line2').value="Christmas"; applyTextConfig("style1","Merry","Christmas",100,"#fceea7"); } }
        window.updateTextConfig=()=> { const k=document.getElementById('font-select').value, l1=document.getElementById('input-line1').value, l2=document.getElementById('input-line2').value, s=document.getElementById('slider-fontsize').value, c=document.getElementById('color-picker').value; localStorage.setItem('v16_text_config',JSON.stringify({fontKey:k,line1:l1,line2:l2,size:s,color:c})); applyTextConfig(k,l1,l2,s,c); };
        function applyTextConfig(k,l1,l2,s,c) { const st=FONT_STYLES[k]||FONT_STYLES['style1']; const t1=document.getElementById('display-line1'), t2=document.getElementById('display-line2'), ct=document.getElementById('title-container'); ct.style.fontFamily=st.font; t1.innerText=l1; t2.innerText=l2; t1.style.letterSpacing=st.spacing; t2.style.letterSpacing=st.spacing; t1.style.textShadow=st.shadow; t2.style.textShadow=st.shadow; t1.style.textTransform=st.transform; t2.style.textTransform=st.transform; t1.style.color=c; t2.style.color=c; const fk=(window.IS_MOBILE)?0.34:0.48; t1.style.fontSize=(fk*s)+"px"; t2.style.fontSize=(fk*s)+"px"; }
        
        window.toggleMusicPlay=()=> { if(!bgmAudio.src) return alert("请先上传音乐"); if(isMusicPlaying){ bgmAudio.pause(); isMusicPlaying=false; } else { bgmAudio.play(); isMusicPlaying=true; } updatePlayBtnUI(isMusicPlaying); };
        window.replayMusic=()=> { if(!bgmAudio.src) return; bgmAudio.currentTime=0; bgmAudio.play(); isMusicPlaying=true; updatePlayBtnUI(true); };
        window.updateVolume=(v)=> { bgmAudio.volume=v/100; };
        function updatePlayBtnUI(p) { document.getElementById('play-btn').innerText = p ? "⏸" : "⏯"; }

        window.updateRotationSpeed=(v)=> { CONFIG.interaction.rotationSpeed = parseFloat(v); };
        
        function refreshHint() {
            const hint = document.getElementById('gesture-hint');
            if (!hint) return;
            const modeName = STATE.mode === 'TREE' ? '聚合 (圣诞树)' : (STATE.mode === 'SCATTER' ? '散开 (星云)' : '抓取照片');
            const tip = (typeof IS_MOBILE !== 'undefined' && IS_MOBILE) ? ' · 拖动旋转 / 双指缩放' : '';
            const cam = (typeof camHint === 'function') ? camHint() : '';
            const text = '状态: ' + modeName + tip + cam;
            if (hint.innerText !== text) hint.innerText = text;
        }

        window.setMode = function(mode) {
            STATE.mode = mode;
            STATE.focusTarget = null;
            refreshHint();
        }

        window.triggerPhotoGrab=()=> { 
            let cp=null,md=Infinity; 
            STATE.focusType=Math.floor(Math.random()*4); 
            particleSystem.filter(p=>p.type==='PHOTO').forEach(p=>{ 
                p.mesh.updateMatrixWorld(); 
                const pos=new THREE.Vector3(); 
                p.mesh.getWorldPosition(pos); 
                const sp=pos.project(camera); 
                const d=Math.hypot(sp.x,sp.y); 
                if(sp.z<1 && d<CONFIG.interaction.grabRadius){
                    if(d<md){md=d;cp=p.mesh;}
                } 
            }); 
            
            if(cp){
                setMode('FOCUS'); 
                STATE.focusTarget=cp; 
            } else {
                setMode('SCATTER');
            }
        };
        
        window.startRotate=(d)=> { if(d==='up')manualRotateState.x=-1; if(d==='down')manualRotateState.x=1; if(d==='left')manualRotateState.y=-1; if(d==='right')manualRotateState.y=1; };
        window.stopRotate=()=> { manualRotateState={x:0,y:0}; };
        window.resetRotation=()=> { STATE.rotation={x:0,y:0}; if(STATE.mode!=='TREE')setMode('TREE'); };

        // ================= V17.6.5: UI + Keyboard =================
window.setupEvents = function() {
            window.addEventListener('resize', () => { 
                camera.aspect = window.innerWidth/window.innerHeight; 
                camera.updateProjectionMatrix(); 
                renderer.setSize(window.innerWidth, window.innerHeight); 
                composer.setSize(window.innerWidth, window.innerHeight); 
            });
            
            document.getElementById('file-input').addEventListener('change', (e) => {
                const files = e.target.files; if(!files.length) return;
                Array.from(files).forEach(f => {
                    const reader = new FileReader();
                    reader.onload = (ev) => {
                        const base64 = ev.target.result;
                        const id = savePhotoToDB(base64);
                        createPhotoTexture(base64, id);
                    }
                    reader.readAsDataURL(f);
                });
            });
            document.getElementById('music-input').addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) {
                    saveMusicToDB(file);
                    bgmAudio.src = URL.createObjectURL(file);
                    bgmAudio.play().then(() => { isMusicPlaying = true; updatePlayBtnUI(true); }).catch(console.error);
                }
            });

            // --- Keyboard Controls ---
window.addEventListener('keydown', (e) => {
                if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;

                const k = e.key.toLowerCase();
                const code = e.code;

                if (k === 'h') window.toggleUI();

                if (code === 'Space') { e.preventDefault(); setMode('TREE'); }
                if (k === 'z') setMode('SCATTER');
                if (k === 'x') triggerPhotoGrab();

                if (code === 'ArrowUp') manualRotateState.x = -1;
                if (code === 'ArrowDown') manualRotateState.x = 1;
                if (code === 'ArrowLeft') manualRotateState.y = -1;
                if (code === 'ArrowRight') manualRotateState.y = 1;
            });

            window.addEventListener('keyup', (e) => {
                const code = e.code;
                if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
                    manualRotateState = { x: 0, y: 0 };
                }
            });
        }

        function initThree() { const c=document.getElementById('canvas-container'); scene=new THREE.Scene(); scene.background=new THREE.Color(CONFIG.colors.bg); scene.fog=new THREE.FogExp2(CONFIG.colors.bg,0.01); camera=new THREE.PerspectiveCamera(42,window.innerWidth/window.innerHeight,0.1,1000); camera.position.set(0,2,CONFIG.camera.z); renderer=new THREE.WebGLRenderer({antialias:!IS_MOBILE,alpha:false,powerPreference:"high-performance"}); renderer.setSize(window.innerWidth,window.innerHeight); renderer.setPixelRatio(Math.min(window.devicePixelRatio,IS_MOBILE?1.6:2)); renderer.toneMapping=THREE.ReinhardToneMapping; renderer.toneMappingExposure=2.2; c.appendChild(renderer.domElement); mainGroup=new THREE.Group(); scene.add(mainGroup); }
        function setupEnvironment() { const p=new THREE.PMREMGenerator(renderer); scene.environment=p.fromScene(new RoomEnvironment(),0.04).texture; }
        function setupLights() { scene.add(new THREE.AmbientLight(0xffffff,0.6)); const i=new THREE.PointLight(0xffaa00,2,20); i.position.set(0,5,0); mainGroup.add(i); const s1=new THREE.SpotLight(0xffcc66,1200); s1.position.set(30,40,40); s1.angle=0.5; s1.penumbra=0.5; scene.add(s1); const s2=new THREE.SpotLight(0x6688ff,600); s2.position.set(-30,20,-30); scene.add(s2); const f=new THREE.DirectionalLight(0xffeebb,0.8); f.position.set(0,0,50); scene.add(f); }
        function setupPostProcessing() { const r=new RenderPass(scene,camera); const b=new UnrealBloomPass(new THREE.Vector2(window.innerWidth,window.innerHeight),1.5,0.4,0.85); b.threshold=0.86; b.strength=IS_MOBILE?0.42:0.55; b.radius=IS_MOBILE?0.32:0.4; composer=new EffectComposer(renderer); composer.addPass(r); composer.addPass(b); }
        function createTextures() { const c=document.createElement('canvas'); c.width=128; c.height=128; const x=c.getContext('2d'); x.fillStyle='#ffffff'; x.fillRect(0,0,128,128); x.fillStyle='#880000'; x.beginPath(); for(let i=-128;i<256;i+=32){x.moveTo(i,0);x.lineTo(i+32,128);x.lineTo(i+16,128);x.lineTo(i-16,0);} x.fill(); caneTexture=new THREE.CanvasTexture(c); caneTexture.wrapS=caneTexture.wrapT=THREE.RepeatWrapping; caneTexture.repeat.set(3,3); }

        window.updateSnowSettings=()=> { CONFIG.snow.sizeBase=parseFloat(document.getElementById('slider-snow-size').value); CONFIG.snow.count=parseInt(document.getElementById('slider-snow-count').value); createSnow(); };
        window.updateSnowSpeed=(v)=> { CONFIG.snow.speed=parseFloat(v); };
        function createSnow() {
            if(snowInstancedMesh){scene.remove(snowInstancedMesh); snowInstancedMesh.geometry.dispose(); snowInstancedMesh.material.dispose(); snowInstancedMesh=null; snowData=[];}
            if(CONFIG.snow.count<=0)return;
            const g=new THREE.IcosahedronGeometry(CONFIG.snow.sizeBase,0);
            const m=new THREE.MeshPhysicalMaterial({color:0xffffff,metalness:0,roughness:0.15,transmission:0.9,thickness:0.5,envMapIntensity:1.5,clearcoat:1,clearcoatRoughness:0.1,ior:1.33});
            snowInstancedMesh=new THREE.InstancedMesh(g,m,CONFIG.snow.count); snowInstancedMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
            for(let i=0;i<CONFIG.snow.count;i++){
                snowDummy.position.set((Math.random()-0.5)*CONFIG.snow.range, Math.random()*CONFIG.snow.range, (Math.random()-0.5)*CONFIG.snow.range);
                snowDummy.rotation.set(Math.random()*Math.PI,Math.random()*Math.PI,Math.random()*Math.PI);
                const s=0.5+Math.random()*CONFIG.snow.sizeVar; snowDummy.scale.set(s,s,s); snowDummy.updateMatrix();
                snowInstancedMesh.setMatrixAt(i,snowDummy.matrix);
                snowData.push({vy:(Math.random()*0.5+0.8), rx:(Math.random()-0.5)*2, ry:(Math.random()-0.5)*2, rz:(Math.random()-0.5)*2});
            } scene.add(snowInstancedMesh);
        }

        class Particle {
            constructor(m,t,d=false){this.mesh=m;this.type=t;this.isDust=d;this.posTree=new THREE.Vector3();this.posScatter=new THREE.Vector3();this.baseScale=m.scale.x;this.photoId=null;const s=(t==='PHOTO')?0.3:2.0;this.spinSpeed=new THREE.Vector3((Math.random()-0.5)*s,(Math.random()-0.5)*s,(Math.random()-0.5)*s);this.calcPos();}
            calcPos(){const h=CONFIG.particles.treeHeight;let t=Math.pow(Math.random(),0.8);const y=(t*h)-(h/2);let rm=Math.max(0.5,CONFIG.particles.treeRadius*(1.0-t));const a=t*50*Math.PI+Math.random()*Math.PI;const r=rm*(0.8+Math.random()*0.4);this.posTree.set(Math.cos(a)*r,y,Math.sin(a)*r);let rs=this.isDust?(12+Math.random()*20):(8+Math.random()*12);const th=Math.random()*Math.PI*2,ph=Math.acos(2*Math.random()-1);this.posScatter.set(rs*Math.sin(ph)*Math.cos(th),rs*Math.sin(ph)*Math.sin(th),rs*Math.cos(ph));}
            update(dt,mode,ft){
                let tg=this.posTree; if(mode==='SCATTER')tg=this.posScatter; else if(mode==='FOCUS'){if(this.mesh===ft){let off=new THREE.Vector3(0,1,38);if(STATE.focusType===1)off.set(-4,2,35);else if(STATE.focusType===2)off.set(3,0,32);else if(STATE.focusType===3)off.set(0,-2.5,30);const im=new THREE.Matrix4().copy(mainGroup.matrixWorld).invert();tg=off.applyMatrix4(im);}else tg=this.posScatter;}
                const ls=(mode==='FOCUS'&&this.mesh===ft)?8.0:4.0; this.mesh.position.lerp(tg,ls*dt);
                if(mode==='SCATTER'){this.mesh.rotation.x+=this.spinSpeed.x*dt;this.mesh.rotation.y+=this.spinSpeed.y*dt;this.mesh.rotation.z+=this.spinSpeed.z*dt;}else if(mode==='TREE'){this.mesh.rotation.x=THREE.MathUtils.lerp(this.mesh.rotation.x,0,dt);this.mesh.rotation.z=THREE.MathUtils.lerp(this.mesh.rotation.z,0,dt);this.mesh.rotation.y+=0.5*dt;}
                if(mode==='FOCUS'&&this.mesh===ft){this.mesh.lookAt(camera.position);if(STATE.focusType===1)this.mesh.rotateZ(0.38);if(STATE.focusType===2)this.mesh.rotateZ(-0.15);if(STATE.focusType===3)this.mesh.rotateX(-0.4);}
                let s=this.baseScale;if(this.isDust){s=this.baseScale*(0.8+0.4*Math.sin(clock.elapsedTime*4+this.mesh.id));if(mode==='TREE')s=0;}else if(mode==='SCATTER'&&this.type==='PHOTO')s=this.baseScale*2.5;else if(mode==='FOCUS'){if(this.mesh===ft){if(STATE.focusType===2)s=3.5;else if(STATE.focusType===3)s=4.8;else s=3.0;}else s=this.baseScale*0.8;}this.mesh.scale.lerp(new THREE.Vector3(s,s,s),6*dt);
            }
        }

        function createParticles() {
            const sg=new THREE.SphereGeometry(0.5,32,32); const bg=new THREE.BoxGeometry(0.55,0.55,0.55); const c=new THREE.CatmullRomCurve3([new THREE.Vector3(0,-0.5,0),new THREE.Vector3(0,0.3,0),new THREE.Vector3(0.1,0.5,0),new THREE.Vector3(0.3,0.4,0)]); const cg=new THREE.TubeGeometry(c,16,0.08,8,false);
            const gm=new THREE.MeshStandardMaterial({color:CONFIG.colors.champagneGold,metalness:1,roughness:0.1,envMapIntensity:2,emissive:0x443300,emissiveIntensity:0.3});
            const grm=new THREE.MeshStandardMaterial({color:CONFIG.colors.deepGreen,metalness:0.2,roughness:0.8,emissive:0x002200,emissiveIntensity:0.2});
            const rm=new THREE.MeshPhysicalMaterial({color:CONFIG.colors.accentRed,metalness:0.3,roughness:0.2,clearcoat:1,emissive:0x330000});
            const cm=new THREE.MeshStandardMaterial({map:caneTexture,roughness:0.4});
            for(let i=0;i<CONFIG.particles.count;i++){const r=Math.random();let m,t;if(r<0.4){m=new THREE.Mesh(bg,grm);t='BOX';}else if(r<0.7){m=new THREE.Mesh(bg,gm);t='GOLD_BOX';}else if(r<0.92){m=new THREE.Mesh(sg,gm);t='GOLD_SPHERE';}else if(r<0.97){m=new THREE.Mesh(sg,rm);t='RED';}else{m=new THREE.Mesh(cg,cm);t='CANE';}const s=0.4+Math.random()*0.5;m.scale.set(s,s,s);m.rotation.set(Math.random()*6,Math.random()*6,Math.random()*6);mainGroup.add(m);particleSystem.push(new Particle(m,t,false));}
            const st=new THREE.Mesh(new THREE.OctahedronGeometry(1.2,0),new THREE.MeshStandardMaterial({color:0xffdd88,emissive:0xffaa00,emissiveIntensity:1,metalness:1,roughness:0}));st.position.set(0,CONFIG.particles.treeHeight/2+1.2,0);mainGroup.add(st);mainGroup.add(photoMeshGroup);
        }
        function createDust(){const g=new THREE.TetrahedronGeometry(0.08,0);const m=new THREE.MeshBasicMaterial({color:0xffeebb,transparent:true,opacity:0.8});for(let i=0;i<CONFIG.particles.dustCount;i++){const ms=new THREE.Mesh(g,m);ms.scale.setScalar(0.5+Math.random());mainGroup.add(ms);particleSystem.push(new Particle(ms,'DUST',true));}}
        function createDefaultPhotos(){const c=document.createElement('canvas');c.width=512;c.height=512;const x=c.getContext('2d');x.fillStyle='#050505';x.fillRect(0,0,512,512);x.strokeStyle='#eebb66';x.lineWidth=15;x.strokeRect(20,20,472,472);x.font='500 60px Times New Roman';x.fillStyle='#eebb66';x.textAlign='center';x.fillText("JOYEUX",256,230);x.fillText("NOEL",256,300);createPhotoTexture(c.toDataURL(),'default');}
        function createPhotoTexture(b,id){
            const img=new Image();
            img.decoding='async';
            img.onload=()=>{
                try{
                    // 统一在 sRGB 画布里重采样：把 P3 / 带 ICC 的图、超大图、非 RGB 的图都规整成 sRGB 像素，
                    // 再交给 WebGL，避免不同来源图片出现偏色 / 过饱和 / 发灰。
                    const MAX=1024;
                    const ow=img.naturalWidth||img.width||1, oh=img.naturalHeight||img.height||1;
                    const k=Math.min(1, MAX/Math.max(ow,oh));
                    const w=Math.max(2,Math.round(ow*k)), h=Math.max(2,Math.round(oh*k));
                    const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
                    const cx=cv.getContext('2d',{colorSpace:'srgb',alpha:false,imageSmoothingQuality:'high'});
                    cx.imageSmoothingEnabled=true; cx.imageSmoothingQuality='high';
                    cx.fillStyle='#000'; cx.fillRect(0,0,w,h);
                    cx.drawImage(img,0,0,w,h);
                    const t=new THREE.CanvasTexture(cv);
                    t.colorSpace=THREE.SRGBColorSpace;
                    t.magFilter=THREE.LinearFilter;
                    t.minFilter=THREE.LinearMipmapLinearFilter;
                    t.generateMipmaps=true;
                    t.anisotropy=Math.min(8, renderer&&renderer.capabilities?renderer.capabilities.getMaxAnisotropy():1);
                    t.needsUpdate=true;
                    addPhotoToScene(t,id,{width:w,height:h});
                }catch(e){
                    console.warn('photo bake failed, fallback to raw texture',e);
                    const t=new THREE.Texture(img); t.colorSpace=THREE.SRGBColorSpace; t.needsUpdate=true; addPhotoToScene(t,id,img);
                }
            };
            img.onerror=()=>console.warn('photo decode failed',id);
            img.src=b;
        }
        function addPhotoToScene(t,id,imgObj){
            const aspect=imgObj.width/imgObj.height; let w=1.2,h=1.2; if(aspect>1)h=w/aspect; else w=h*aspect;
            const fg=new THREE.BoxGeometry(w+0.2,h+0.2,0.05); const fm=new THREE.MeshStandardMaterial({color:0xbfa06a,metalness:0.35,roughness:0.6,envMapIntensity:0.35,toneMapped:true}); const f=new THREE.Mesh(fg,fm); const pg=new THREE.PlaneGeometry(w,h); const pm=new THREE.MeshBasicMaterial({map:t,toneMapped:false}); pm.color.setRGB(0.85,0.85,0.85); const p=new THREE.Mesh(pg,pm); p.position.z=0.04; const g=new THREE.Group(); g.add(f); g.add(p); const s=0.8; g.scale.set(s,s,s); photoMeshGroup.add(g); const pt=new Particle(g,'PHOTO',false); pt.photoId=id; pt.texture=t; particleSystem.push(pt);
        }
        window.applyParticleSettings=()=>{const ph=particleSystem.filter(p=>p.type==='PHOTO');const tr=[];mainGroup.children.forEach(c=>{if(c!==photoMeshGroup)tr.push(c)});tr.forEach(c=>mainGroup.remove(c));particleSystem=[...ph];CONFIG.particles.count=parseInt(document.getElementById('slider-tree').value);CONFIG.particles.dustCount=parseInt(document.getElementById('slider-dust').value);createParticles();createDust();createSnow();};

        // ---------- 摄像头 / 手势：带可见状态与重试 ----------
        let CAM_STATE = 'idle', camStream = null, camStarting = false, modelStarting = false;

        function camHint() {
            switch (CAM_STATE) {
                case 'live': return STATE.hand.detected ? ' · 手势识别中' : ' · 等待手势（20-30cm）';
                case 'requesting': return ' · 正在请求摄像头…';
                case 'loading-model': return ' · 摄像头已开启，正在加载手势模型…';
                case 'denied': return ' · 摄像头权限被拒：点『开启手势』重试';
                case 'busy': return ' · 摄像头被其他页面占用：关掉后重新开启';
                case 'no-device': return ' · 没找到摄像头';
                case 'ended': return ' · 摄像头已断开：重新开启手势';
                case 'error': return ' · 摄像头异常：重新开启手势';
                default: return '';
            }
        }

        function setCamState(state, detail) {
            CAM_STATE = state;
            window.CAM_STATE = state;
            const dot = document.getElementById('cam-status');
            if (dot) {
                dot.classList.toggle('active', state === 'live');
                const c = state === 'live' ? '#00ff00' : (state === 'requesting' ? '#ffcc00' : '#ff3333');
                dot.style.background = c;
                dot.style.boxShadow = '0 0 6px ' + c;
            }
            const names = { idle: '摄像头未启动', requesting: '正在请求摄像头…', 'loading-model': '摄像头已开启，正在加载手势模型…',
                            live: '手势已开启，请把手放在前置摄像头前', denied: '权限被拒',
                            busy: '被其他页面占用', 'no-device': '未找到摄像头', ended: '摄像头已断开', error: '摄像头异常' };
            const msg = document.getElementById('cam-msg');
            const message = detail ? ((names[state] || state) + '：' + detail) : (names[state] || state);
            if (msg) msg.innerText = message;
            const feedback = document.getElementById('camera-feedback');
            if (feedback) {
                feedback.textContent = message;
                feedback.classList.toggle('show', state !== 'idle');
                feedback.classList.toggle('error', ['denied', 'busy', 'no-device', 'ended', 'error'].includes(state));
            }
            const pending = state === 'requesting' || state === 'loading-model';
            document.getElementById('toggle-cam-btn').textContent = pending ? '✋ 连接中…' : state === 'live' ? '✋ 关闭手势' : '✋ 开启手势';
            document.querySelector('#mb-cam span').textContent = pending ? '连接中' : state === 'live' ? '关闭手势' : '手势';
            const btn = document.getElementById('cam-retry');
            if (btn) btn.classList.toggle('show', !['live', 'requesting', 'loading-model'].includes(state));
            refreshHint();
        }

        function withTimeout(promise, ms, reason) {
            let timer;
            return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(reason)), ms); })])
                .finally(() => clearTimeout(timer));
        }

        function waitForVideoFrame(video) {
            if (video.readyState >= 2 && video.videoWidth > 0) return Promise.resolve();
            return new Promise((resolve, reject) => {
                const timer = setTimeout(() => { cleanup(); reject(new Error('VideoFrameTimeout')); }, 12000);
                const cleanup = () => {
                    clearTimeout(timer);
                    video.removeEventListener('loadeddata', ready);
                    video.removeEventListener('playing', ready);
                };
                const ready = () => {
                    if (video.readyState < 2 || video.videoWidth === 0) return;
                    cleanup();
                    resolve();
                };
                video.addEventListener('loadeddata', ready);
                video.addEventListener('playing', ready);
                ready();
            });
        }

        async function startCamera() {
            if (camStarting) return false;
            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { setCamState('no-device'); return false; }
            camStarting = true;
            try {
                if (camStream) { camStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} }); camStream = null; }
                setCamState('requesting');
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
                    audio: false
                });
                camStream = stream;
                videoElement = document.getElementById('webcam-video');
                videoElement.srcObject = stream;
                videoElement.muted = true;
                videoElement.playsInline = true;
                await withTimeout(videoElement.play(), 12000, 'VideoPlayTimeout');
                await waitForVideoFrame(videoElement);
                const track = stream.getVideoTracks()[0];
                if (track) track.addEventListener('ended', () => {
                    if (camStream !== stream) return;
                    camStream = null;
                    videoElement.srcObject = null;
                    setCamState('ended');
                });
                setCamState(handLandmarker ? 'live' : 'loading-model');
                return true;
            } catch (e) {
                const n = (e && e.name) || '';
                if (camStream) camStream.getTracks().forEach(t => { try { t.stop(); } catch (_) {} });
                camStream = null;
                if (videoElement) videoElement.srcObject = null;
                if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') {
                    setCamState('denied', '请在浏览器的网站设置中允许摄像头，再点手势重试');
                } else if (n === 'NotReadableError' || n === 'TrackStartError' || n === 'AbortError') {
                    setCamState('busy', '关掉其他占用摄像头的标签页');
                    setTimeout(() => { if (CAM_STATE === 'busy') startCamera(); }, 4000);
                } else if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') {
                    setCamState('no-device');
                } else if (e.message === 'VideoPlayTimeout' || e.message === 'VideoFrameTimeout' || n === 'NotSupportedError') {
                    setCamState('error', '已获授权，但视频没有开始播放；请重新点手势');
                } else {
                    setCamState('error', n || String(e));
                }
                console.warn('camera unavailable', e);
                return false;
            } finally {
                camStarting = false;
            }
        }

        async function initMediaPipe() {
            if (modelStarting) return;
            modelStarting = true;
            try {
                if (!(await startCamera())) return;
                const v = await FilesetResolver.forVisionTasks("./vendor/mediapipe/wasm");
                const opts = (delegate) => ({ baseOptions: { modelAssetPath: "./vendor/mediapipe/hand_landmarker.task", delegate: delegate }, runningMode: "VIDEO", numHands: 1 });
                try { handLandmarker = await HandLandmarker.createFromOptions(v, opts("GPU")); }
                catch (errGPU) { console.warn('GPU delegate failed, retry CPU', errGPU); handLandmarker = await HandLandmarker.createFromOptions(v, opts("CPU")); }
                setCamState('live');
                if (!predictionLoopStarted) { predictionLoopStarted = true; predictWebcam(); }
            } catch (e) {
                console.warn('hand model failed', e);
                if (camStream) camStream.getTracks().forEach(t => t.stop());
                camStream = null;
                if (videoElement) videoElement.srcObject = null;
                setCamState('error', '摄像头已授权，但手势模型加载失败；请点手势重试');
            } finally {
                modelStarting = false;
            }
        }

        (function bindCamRetry() {
            const b = document.getElementById('cam-retry');
            if (b) b.addEventListener('click', () => { if (handLandmarker) startCamera(); else initMediaPipe(); });
        })();

        window.addEventListener('pagehide', () => {
            if (camStream) camStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
        });
        let lvt=-1,lastDetect=0,detectErrors=0,predictionLoopStarted=false;
        async function predictWebcam(){
            if(videoElement&&handLandmarker&&videoElement.readyState>=2&&videoElement.currentTime!==lvt){
                const now=performance.now();
                if(now-lastDetect>=(IS_MOBILE?70:33)){
                    lastDetect=now;lvt=videoElement.currentTime;
                    try{
                        const r=handLandmarker.detectForVideo(videoElement,now);
                        detectErrors=0;
                        processGestures(r);refreshHint();
                        document.getElementById('cam-status').classList.toggle('active',r.landmarks.length>0);
                    }catch(e){
                        console.warn('hand detection failed',e);
                        if(++detectErrors>=3){
                            if(camStream) camStream.getTracks().forEach(t=>t.stop());
                            camStream=null;
                            if(videoElement) videoElement.srcObject=null;
                            handLandmarker.close();handLandmarker=null;
                            setCamState('error','手势识别运行失败；请点手势重试');
                        }
                    }
                }
            }
            requestAnimationFrame(predictWebcam);
        }
        function processGestures(r){if(r.landmarks&&r.landmarks.length>0){STATE.hand.detected=true;const lm=r.landmarks[0];STATE.hand.x=(lm[9].x-0.5)*2;STATE.hand.y=(lm[9].y-0.5)*2;const thumb=lm[4],index=lm[8],wrist=lm[0],middle=lm[12];const pd=Math.hypot(thumb.x-index.x,thumb.y-index.y);const od=Math.hypot(middle.x-wrist.x,middle.y-wrist.y);if(STATE.mode==='FOCUS'){if(pd>0.1)setMode('SCATTER');return;}if(pd<0.05&&STATE.mode!=='FOCUS')triggerPhotoGrab();else if(od>0.4)setMode('SCATTER');else if(od<0.2)setMode('TREE');}else STATE.hand.detected=false;}

        window.setupEvents=()=>{
            window.addEventListener('resize',()=>{camera.aspect=window.innerWidth/window.innerHeight;camera.updateProjectionMatrix();renderer.setSize(window.innerWidth,window.innerHeight);composer.setSize(window.innerWidth,window.innerHeight)});
            document.getElementById('file-input').addEventListener('change',e=>{Array.from(e.target.files).forEach(f=>{const r=new FileReader();r.onload=ev=>{const i=new Image();i.src=ev.target.result;i.onload=()=>{const id=savePhotoToDB(ev.target.result);createPhotoTexture(ev.target.result,id)}};r.readAsDataURL(f)})});
            document.getElementById('music-input').addEventListener('change',e=>{const f=e.target.files[0];if(f){saveMusicToDB(f);bgmAudio.src=URL.createObjectURL(f);bgmAudio.play().then(()=>{isMusicPlaying=true;updatePlayBtnUI(true)}).catch(console.error)}});
            
            // 键盘交互
window.addEventListener('keydown', (e) => {
                if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
                const code = e.code;
                const k = e.key.toLowerCase();
                
                if (k === 'h') window.toggleUI();
                if (code === 'Space') { e.preventDefault(); setMode('TREE'); }
                if (k === 'z') setMode('SCATTER');
                if (k === 'x') triggerPhotoGrab();

                if (code === 'ArrowUp') manualRotateState.x = -1;
                if (code === 'ArrowDown') manualRotateState.x = 1;
                if (code === 'ArrowLeft') manualRotateState.y = -1;
                if (code === 'ArrowRight') manualRotateState.y = 1;
            });
            window.addEventListener('keyup', (e) => {
                const code = e.code;
                if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) manualRotateState = { x: 0, y: 0 };
            });
        }
        window.openDeleteManager=async()=>{document.getElementById('delete-manager').classList.remove('hidden');const g=document.getElementById('photo-grid');g.innerHTML='';const ps=await loadPhotosFromDB();if(!ps||ps.length===0)g.innerHTML='<div style="color:#888;">暂无照片</div>';else ps.forEach(p=>{const d=document.createElement('div');d.className='photo-item';const i=document.createElement('img');i.className='photo-thumb';i.src=p.data;const b=document.createElement('div');b.className='delete-x';b.innerText='X';b.onclick=e=>{e.stopPropagation();confirmDelete(p.id,d)};d.appendChild(i);d.appendChild(b);g.appendChild(d)})}
        window.confirmDelete=(id,el)=>{deletePhotoFromDB(id);el.remove();const p=particleSystem.find(pa=>pa.photoId===id);if(p){photoMeshGroup.remove(p.mesh);particleSystem.splice(particleSystem.indexOf(p),1)}}
        window.clearAllPhotos=()=>{if(confirm("确定要清空所有照片吗？")){clearPhotosDB();particleSystem.filter(p=>p.type==='PHOTO').forEach(p=>photoMeshGroup.remove(p.mesh));particleSystem=particleSystem.filter(p=>p.type!=='PHOTO');window.openDeleteManager()}}
        window.closeDeleteManager=()=>{document.getElementById('delete-manager').classList.add('hidden')}

        function animate() {
            requestAnimationFrame(animate); const dt=Math.min(clock.getDelta(),0.05); const et=clock.getElapsedTime();
            if(snowInstancedMesh&&STATE.mode==='TREE'){
                snowInstancedMesh.visible=true;
                for(let i=0;i<CONFIG.snow.count;i++){
                    snowInstancedMesh.getMatrixAt(i,snowDummy.matrix);snowDummy.matrix.decompose(snowDummy.position,snowDummy.quaternion,snowDummy.scale);const d=snowData[i];
                    snowDummy.position.y-=d.vy*CONFIG.snow.speed*dt;snowDummy.position.x+=Math.sin(et*0.5+i)*2.5*dt;snowDummy.position.z+=Math.cos(et*0.3+i)*1.5*dt;
                    snowDummy.rotation.x+=d.rx*dt;snowDummy.rotation.y+=d.ry*dt;snowDummy.rotation.z+=d.rz*dt;
                    if(snowDummy.position.y<-25){snowDummy.position.y=40;snowDummy.position.x=(Math.random()-0.5)*CONFIG.snow.range;snowDummy.position.z=(Math.random()-0.5)*CONFIG.snow.range;}
                    snowDummy.updateMatrix();snowInstancedMesh.setMatrixAt(i,snowDummy.matrix);
                } snowInstancedMesh.instanceMatrix.needsUpdate=true;
            } else if(snowInstancedMesh)snowInstancedMesh.visible=false;

            // Updated Rotation Logic
if(manualRotateState.x!==0||manualRotateState.y!==0){const s=CONFIG.interaction.rotationSpeed*2.0;STATE.rotation.x+=manualRotateState.x*s*dt;STATE.rotation.y+=manualRotateState.y*s*dt;}
            else if(STATE.mode==='SCATTER'&&STATE.hand.detected){const th=0.3,s=CONFIG.interaction.rotationSpeed;if(STATE.hand.x>th)STATE.rotation.y-=s*dt*(STATE.hand.x-th);else if(STATE.hand.x<-th)STATE.rotation.y-=s*dt*(STATE.hand.x+th);if(STATE.hand.y<-th)STATE.rotation.x+=s*dt*(-STATE.hand.y-th);else if(STATE.hand.y>th)STATE.rotation.x-=s*dt*(STATE.hand.y-th);}
            else{if(STATE.mode==='TREE'){STATE.rotation.y+=0.3*dt;STATE.rotation.x+=(0-STATE.rotation.x)*2.0*dt;}else STATE.rotation.y+=0.1*dt;}
            
            mainGroup.rotation.y=STATE.rotation.y;mainGroup.rotation.x=STATE.rotation.x;
            particleSystem.forEach(p=>p.update(dt,STATE.mode,STATE.focusTarget));
            composer.render();
        }
        // ================= 移动端运行时 (v17.6.5-m) =================
        const IS_MOBILE = (window.matchMedia && (window.matchMedia('(max-width: 760px)').matches || window.matchMedia('(hover: none) and (pointer: coarse)').matches)) || /Android|iPhone|iPad|iPod|HarmonyOS|Mobile/i.test(navigator.userAgent);
        window.IS_MOBILE = IS_MOBILE;
        if (IS_MOBILE) {
            CONFIG.particles.count = 700;
            CONFIG.particles.dustCount = 1000;
            CONFIG.snow.count = 600;
            const setSlider = (id, v, max) => { const el = document.getElementById(id); if (el) { if (max) el.max = max; el.value = v; } };
            setSlider('slider-tree', 700, 1600);
            setSlider('slider-dust', 1000, 2500);
            setSlider('slider-snow-count', 600, 1500);
            const sheet = document.getElementById('left-sidebar');
            const bottomPanel = document.querySelector('.bottom-left-panel');
            if (sheet && bottomPanel) sheet.appendChild(bottomPanel);
            window.__sheet = function (open) {
                const s = document.getElementById('left-sidebar');
                if (!s) return;
                s.style.transition = 'transform .35s cubic-bezier(.4,0,.2,1), opacity .35s';
                s.style.transform = open ? 'none' : 'translateY(calc(100% + 130px))';
                s.style.opacity = open ? '1' : '0';
                s.style.pointerEvents = open ? 'auto' : 'none';
                window.__sheetOpen = !!open;
                const btn = document.getElementById('mb-settings');
                if (btn) btn.style.borderColor = open ? 'rgba(212,175,55,.95)' : 'rgba(212,175,55,.35)';
            };
            window.__sheet(false);
            window.toggleUI = function () { window.__sheet(!window.__sheetOpen); };
            document.querySelectorAll('button.elegant-btn').forEach(b => {
                if (!/\((SPACE|Z|X)\)/i.test(b.textContent || '')) return;
                b.textContent = b.textContent.replace(/\s*\((SPACE|Z|X)\)/gi, '').trim();
            });
            document.addEventListener('dblclick', e => e.preventDefault(), { passive: false });
        }

        window.toggleFullScreen = function () {
            const el = document.documentElement;
            const req = el.requestFullscreen || el.webkitRequestFullscreen;
            const exit = document.exitFullscreen || document.webkitExitFullscreen;
            const active = document.fullscreenElement || document.webkitFullscreenElement;
            if (!active) {
                if (!req) { window.toggleUI(); return; }
                try { const p = req.call(el); if (p && p.catch) p.catch(() => window.toggleUI()); } catch (err) { window.toggleUI(); }
            } else if (exit) { try { exit.call(document); } catch (err) {} }
        };

        (function mobileInput() {
            const surface = document.getElementById('canvas-container');
            if (surface) {
                surface.style.touchAction = 'none';
                const ptrs = new Map();
                let pinch = 0;
                surface.addEventListener('pointerdown', e => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); try { surface.setPointerCapture(e.pointerId); } catch (_) {} });
                surface.addEventListener('pointermove', e => {
                    const p = ptrs.get(e.pointerId); if (!p) return;
                    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
                    if (ptrs.size === 1) {
                        STATE.rotation.y += dx * 0.006;
                        STATE.rotation.x = Math.max(-1.0, Math.min(1.0, STATE.rotation.x + dy * 0.004));
                        manualRotateState = { x: 0, y: 0 };
                    } else if (ptrs.size === 2) {
                        const a = [...ptrs.values()];
                        const d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y);
                        if (pinch && camera) camera.position.z = Math.max(26, Math.min(88, camera.position.z - (d - pinch) * 0.22));
                        pinch = d;
                    }
                }, { passive: true });
                const release = e => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = 0; };
                ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => surface.addEventListener(n, release));
            }

            document.querySelectorAll('.dir-btn[onmousedown]').forEach(el => {
                const m = (el.getAttribute('onmousedown') || '').match(/startRotate\('(\w+)'\)/);
                if (!m) return;
                const dir = m[1];
                el.onmousedown = null; el.onmouseup = null; el.onmouseleave = null;
                el.addEventListener('pointerdown', ev => { ev.preventDefault(); window.startRotate(dir); });
                ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => el.addEventListener(n, () => window.stopRotate()));
            });

            const bind = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
            bind('mb-tree', () => window.setMode('TREE'));
            bind('mb-scatter', () => window.setMode('SCATTER'));
            bind('mb-grab', () => window.triggerPhotoGrab());
            bind('mb-cam', () => window.toggleHandControl());
            bind('mb-settings', () => { if (window.__sheet) window.__sheet(!window.__sheetOpen); });

            const unlock = () => {
                if (bgmAudio && bgmAudio.src) bgmAudio.play().then(() => { isMusicPlaying = true; updatePlayBtnUI(true); }).catch(() => {});
                document.removeEventListener('pointerdown', unlock);
            };
            document.addEventListener('pointerdown', unlock);
        })();

        init();
    

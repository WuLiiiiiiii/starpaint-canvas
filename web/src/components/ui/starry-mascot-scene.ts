import { ACESFilmicToneMapping, CapsuleGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, SphereGeometry, SRGBColorSpace, WebGLRenderer } from "three";

/** Original geometry; the face turns with the sphere instead of deforming a flat image. */
export function createStarryMascotScene(canvas: HTMLCanvasElement) {
    const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = ACESFilmicToneMapping;
    const scene = new Scene();
    const camera = new PerspectiveCamera(35, 1, .1, 20);
    camera.position.set(0, 0, 3.9);
    const head = new Group();
    scene.add(head);
    const bodyGeometry = new SphereGeometry(1, 48, 32);
    const bodyMaterial = new MeshStandardMaterial({ color: 0x292d31, roughness: .82, metalness: 0 });
    head.add(new Mesh(bodyGeometry, bodyMaterial));
    const eyeGeometry = new CapsuleGeometry(.078, .34, 6, 12);
    const eyeMaterial = new MeshStandardMaterial({ color: 0xf5f8fc, roughness: .55, metalness: 0 });
    const eyes = [-.215, .215].map((x, index) => {
        const pivot = new Group();
        const y = index === 0 ? .12 : .085;
        pivot.position.set(x, y, Math.sqrt(1 - x * x - y * y) + .018);
        pivot.rotation.y = Math.asin(x);
        pivot.rotation.z = -.1;
        const eye = new Mesh(eyeGeometry, eyeMaterial);
        eye.scale.z = .2;
        pivot.add(eye);
        head.add(pivot);
        return pivot;
    });
    scene.add(new HemisphereLight(0xe8f0fc, 0x080a10, 1.6));
    const key = new DirectionalLight(0xffffff, 3.4);
    key.position.set(-3, 4, 5);
    scene.add(key);
    const rim = new DirectionalLight(0x9bb9da, 1.1);
    rim.position.set(3, 1, -3);
    scene.add(rim);
    return {
        resize(width: number, height: number) {
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.setSize(Math.max(1, width), Math.max(1, height), false);
            camera.aspect = width / Math.max(1, height);
            camera.updateProjectionMatrix();
        },
        render(seconds: number) {
            const turn = Math.sin(seconds * Math.PI * 2 / 8.4);
            head.rotation.set(Math.sin(seconds * Math.PI * 2 / 6.4) * .16 - .06, turn * .88, -turn * .12);
            const blinkPhase = seconds % 4.7;
            const blink = Math.max(.07, 1 - Math.exp(-Math.pow((blinkPhase - 1.6) / .065, 2)));
            eyes.forEach((eye) => { eye.scale.y = blink; });
            renderer.render(scene, camera);
        },
        dispose() {
            bodyGeometry.dispose(); bodyMaterial.dispose(); eyeGeometry.dispose(); eyeMaterial.dispose();
            renderer.dispose(); renderer.forceContextLoss();
        },
    };
}

import * as THREE from 'three';

export function createBeaconSystem(landmarks, worldRoot) {
  const MAX_BEACONS = 16;

  const ringGeo = new THREE.TorusGeometry(2.6, 0.14, 10, 32);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xa6f7e8,
    transparent: true,
    opacity: 0.78,
  });

  const pillarGeo = new THREE.CylinderGeometry(0.18, 0.9, 55, 10, 1, true);
  pillarGeo.translate(0, 27.5, 0);
  const pillarMat = new THREE.MeshBasicMaterial({
    color: 0x9ef4e8,
    transparent: true,
    opacity: 0.24,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const ringDiscoveredMat = new THREE.MeshBasicMaterial({
    color: 0xffd782,
    transparent: true,
    opacity: 0.72,
  });
  const pillarDiscoveredMat = new THREE.MeshBasicMaterial({
    color: 0xffd782,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  const slots = [];
  for (let i = 0; i < MAX_BEACONS; i++) {
    const group = new THREE.Group();
    const ring = new THREE.Mesh(ringGeo, ringMat);
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    group.add(ring);
    group.add(pillar);
    group.visible = false;
    worldRoot.add(group);
    slots.push({ group, ring, pillar });
  }

  function update(time, playerX, playerZ, originX, originZ) {
    const nearby = landmarks.queryNearby(playerX, playerZ, 1100);
    const list = nearby.beacons.slice(0, MAX_BEACONS);

    for (let i = 0; i < MAX_BEACONS; i++) {
      const slot = slots[i];
      if (i >= list.length) {
        slot.group.visible = false;
        continue;
      }
      const b = list[i];
      slot.group.visible = true;
      slot.group.position.set(
        b.x - originX,
        b.y + Math.sin(time * 1.4 + i) * 0.45,
        b.z - originZ
      );
      slot.ring.rotation.y = time * 0.55 + i;
      slot.ring.rotation.x = Math.sin(time * 0.7 + i) * 0.25;

      slot.ring.material = b.discovered ? ringDiscoveredMat : ringMat;
      slot.pillar.material = b.discovered ? pillarDiscoveredMat : pillarMat;
    }
  }

  function dispose() {
    for (const s of slots) worldRoot.remove(s.group);
    ringGeo.dispose();
    pillarGeo.dispose();
    ringMat.dispose();
    pillarMat.dispose();
    ringDiscoveredMat.dispose();
    pillarDiscoveredMat.dispose();
  }

  return { update, dispose };
}

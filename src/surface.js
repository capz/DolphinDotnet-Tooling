import {Matrix4, Plane, Triangle, Vector2, Vector3} from 'three'

// Follow the surface while the pointer is over the grabbed island. Beyond
// its silhouette, extend the last triangle instead of jumping to another UV.
export function surfaceDrag(hit, graph, island, snap) {
  const {object, instanceId} = hit
  const chart = graph.island(hit.faceIndex)
  const before = island.pose
  // Reading the live UVs here would feed the previous preview into each move.
  const source = island.uv.clone()
  const triangle = new Triangle(), plane = new Plane()
  const world = object.matrixWorld.clone()
  if (instanceId != null) {
    const local = new Matrix4()
    object.getMatrixAt(instanceId,local)
    world.multiply(local)
  }
  let face
  function follow({face:next}) {
    face = next
    for (const key of ['a','b','c']) {
      object.getVertexPosition(face[key],triangle[key]).applyMatrix4(world)
    }
    triangle.getPlane(plane)
  }
  function mapped(weights) {
    return Triangle.getInterpolatedAttribute(source,face.a,face.b,face.c,weights,new Vector2())
  }
  follow(hit)
  const anchor = mapped(hit.barycoord)
  const delta = (value, size) => snap ? Math.round(value*size)/size : value
  function move(caster) {
    const next = caster.intersectObject(object,false)[0]
    let weights
    if (next && next.instanceId===instanceId && graph.island(next.faceIndex)===chart &&
        (!island.polygons || island.polygons.has(next.faceIndex))) {
      follow(next)
      weights = next.barycoord
    } else {
      // Grazing rays can hit the extended plane arbitrarily far away.
      if (Math.abs(caster.ray.direction.dot(plane.normal))<.025) return
      const point = caster.ray.intersectPlane(plane,new Vector3())
      if (!point) return
      weights = triangle.getBarycoord(point,new Vector3())
      if (!weights) return
    }
    const current = mapped(weights)
    // Move the sampling coordinates against the pointer so the grabbed
    // texel stays under it, including on mirrored, rotated and flipped maps.
    const du = before.du + delta(anchor.x-current.x,island.width)
    const dv = before.dv + delta(anchor.y-current.y,island.height)
    if (!Number.isFinite(du) || !Number.isFinite(dv)) return
    if (du===island.pose.du && dv===island.pose.dv) return
    island.apply({...before,du,dv})
    return true
  }
  function finish(cancel) {
    if (island.pose.du===before.du && island.pose.dv===before.dv) return
    if (cancel) island.apply(before)
    else return island.command(before,island.pose)
  }
  return {move,finish}
}

import * as T from 'three'

// Five soft reflectors at different elevations create highlights of different widths.
export function studio(renderer: T.WebGLRenderer) {
  const stage = new T.Scene()
  stage.background = new T.Color(0.006, 0.009, 0.015)
  const panels: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>[] = []
  function panel(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    angle: number,
    intensity: number,
    tint: string,
  ) {
    const mat = new T.MeshBasicMaterial({
      color: new T.Color(tint).multiplyScalar(intensity),
      side: T.DoubleSide,
    })
    const o = new T.Mesh(new T.PlaneGeometry(w, h), mat)
    o.position.set(x, y, z)
    o.lookAt(0, 0, 0)
    o.rotateZ(angle)
    stage.add(o)
    panels.push(o)
  }
  panel(-4, 5, -7, 7.1, 0.7, -0.68, 3.6, '#c5deff')
  panel(-4, 2, 3, 7.3, 1.8, 0.24, 6.1, '#ffe4c2')
  panel(4, 1, -5, 7, 0.52, 0.1, 9, '#d2e3ff')
  panel(7, 4, 0, 3, 8, 0.1, 4.7, '#fcdbc0')
  panel(-3, 1, 5, 5, 0.68, -0.3, 2, '#d3e0ff')
  const gen = new T.PMREMGenerator(renderer)
  const tex = gen.fromScene(stage, 0.028, 0.1, 60)
  gen.dispose()
  panels.forEach((o) => {
    o.geometry.dispose()
    o.material.dispose()
  })
  return tex
}

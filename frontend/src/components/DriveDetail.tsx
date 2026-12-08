import type { RouteEntry } from '../routes'

function RoadTrace({path}: {path: [number, number][]}) {
  const [lat0, lng0] = path[0]
  const longitudeScale = Math.cos(lat0 * Math.PI / 180)
  const points = path.map(([lat, lng]) => [(lng - lng0) * longitudeScale, lat0 - lat])
  let left = 0, right = 0, top = 0, bottom = 0
  for (const [x, y] of points) {
    left = Math.min(left, x)
    right = Math.max(right, x)
    top = Math.min(top, y)
    bottom = Math.max(bottom, y)
  }
  const scale = Math.min(264 / Math.max(right - left, 1e-9), 90 / Math.max(bottom - top, 1e-9))
  const drawing = points.map(([x, y]) => [140 + (x - (left + right) / 2) * scale, 52 + (y - (top + bottom) / 2) * scale])
  const start = drawing[0], end = drawing[drawing.length - 1]
  return <svg className="road-trace" viewBox="0 0 280 104" role="img" aria-label="자동차 도로 경로 윤곽. 원은 출발지, 사각형은 도착지입니다.">
    <polyline points={drawing.map(point => point.join(',')).join(' ')} fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
    <circle cx={start[0]} cy={start[1]} r="4" fill="white" stroke="currentColor" strokeWidth="2" />
    <rect x={end[0]-4} y={end[1]-4} width="8" height="8" fill="currentColor" />
  </svg>
}

export default function DriveDetail({ entry, origin, destination, retry }: {
  entry?: RouteEntry; origin: string; destination: string; retry: () => void
}) {
  const route = entry?.status === 'ok' ? entry.route : undefined
  const drive = route?.drive
  return <div className="route-summary" aria-live="polite">
    <strong>{origin} → {destination}</strong>
    {entry?.status === 'error' ? <>
      <p>자동차 경로 조회 실패 · {entry.message}</p>
      <button className="btn ghost" onClick={retry}>다시 조회</button>
    </> : route && drive ? <>
      <p>지금 출발 기준 약 {route.totalMinutes}분 · {(drive.distance / 1000).toFixed(1)}km</p>
      <RoadTrace path={route.segments[0].path} />
      <small>○ 출발 · ■ 도착</small>
      <p>{drive.roads.length ? drive.roads.join(' → ') : '도로명이 제공되지 않는 경로예요.'}</p>
      {drive.taxi != null && <p>예상 택시비 {drive.taxi.toLocaleString()}원</p>}
    </> : <p className="route-loading"><span className="spinner small" /> 자동차 경로를 불러오는 중…</p>}
  </div>
}

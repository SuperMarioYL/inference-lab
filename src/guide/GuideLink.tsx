import { ArrowLeft, Footprints } from 'lucide-react'
import { guideParams, type GuidePoint } from './story'

export function GuideLink({ point }: { point?: GuidePoint }) {
  return (
    <a className="guide-link" href={point ? '#guide?' + guideParams(point) : '#guide'}>
      {point ? <ArrowLeft /> : <Footprints />}
      {point ? '返回导览' : '入门导览'}
    </a>
  )
}

import { useEffect } from 'react'
import { Thumb } from './AssetGrid'
import { useLibrary } from '../lib/library'
import {
  rankSimilarAssets,
  SIMILAR_DISTANCE,
  similarityPercent
} from '../lib/similar'
import type { Asset } from '../lib/types'

type Props = {
  asset: Asset
  onOpen: (id: string) => void
}

export default function SimilarAssets({ asset, onOpen }: Props) {
  const assets = useLibrary((state) => state.assets)
  const ensurePhashes = useLibrary((state) => state.ensurePhashes)
  const progress = useLibrary((state) => state.phashProgress)

  useEffect(() => {
    void ensurePhashes()
  }, [ensurePhashes])

  const matches = asset.phash
    ? rankSimilarAssets(assets, asset.phash, {
        limit: 6,
        maxDistance: SIMILAR_DISTANCE,
        excludeId: asset.id
      })
    : []

  return (
    <section className="detail-section">
      <h5>相似表情</h5>
      {matches.length > 0 ? (
        <div className="similar-mini-grid">
          {matches.map(({ asset: item, distance }) => (
            <button
              key={item.id}
              type="button"
              className="similar-mini"
              title={`${item.name} · 相似度 ${similarityPercent(distance)}%`}
              onClick={() => onOpen(item.id)}
            >
              <Thumb id={item.id} />
            </button>
          ))}
        </div>
      ) : (
        <p className="detail-hint">
          {progress
            ? `正在建立相似索引 ${progress.done}/${progress.total}…`
            : '暂无相似表情'}
        </p>
      )}
    </section>
  )
}

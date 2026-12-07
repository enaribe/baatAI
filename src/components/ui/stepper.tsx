interface StepperProps {
  current: number
  total: number
  labels?: string[]
  onJump?: (step: number) => void
}

/**
 * Stepper dark Daandé — "étape 2/5" en mono + barres de progression + label actif.
 * Reproduit la spec du mock (Auth.html).
 */
export function Stepper({ current, total, labels, onJump }: StepperProps) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className="text-[11px] text-[#62666d]"
        style={{ fontFamily: 'var(--font-mono)' }}
      >
        étape {current}/{total}
      </span>
      {/* Barres en currentColor : text-[#f7f8f8] est remappé en mode clair
          (theme-remap.css) et restauré dans les zones restées sombres. */}
      <div className="flex gap-1 text-[#f7f8f8]">
        {Array.from({ length: total }).map((_, i) => {
          const filled = i + 1 <= current
          const canJump = onJump && i + 1 <= current
          return (
            <button
              key={i}
              type="button"
              title={labels?.[i]}
              onClick={() => (canJump ? onJump?.(i + 1) : undefined)}
              aria-label={labels?.[i] ?? `Étape ${i + 1}`}
              className={`rounded-sm border-0 p-0 bg-current ${filled ? '' : 'opacity-20'}`}
              style={{
                width: 22,
                height: 3,
                cursor: canJump ? 'pointer' : 'default',
              }}
            />
          )
        })}
      </div>
      {labels && (
        <span
          className="text-[12px] text-[#8a8f98] hidden sm:inline"
          style={{
            fontFamily: 'var(--font-body)',
            fontFeatureSettings: "'cv01','ss03'",
          }}
        >
          {labels[current - 1]}
        </span>
      )}
    </div>
  )
}

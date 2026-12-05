import { useSound, sfx } from './sound.js'
import './sound.css'

// The small sound button (bottom right). Audio can only start after a gesture, so until then it invites a tap.
export default function SoundToggle() {
  const { muted, running } = useSound()
  const label = muted ? 'Sound off' : running ? 'Sound on' : 'Tap for sound'
  return (
    <button type="button" className={'park-sound' + (!muted && !running ? ' is-waiting' : '')} onClick={() => sfx.toggle()} aria-label={muted ? 'Turn sound on' : running ? 'Turn sound off' : 'Start sound'} aria-pressed={!muted && running}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5H4z" fill="currentColor" stroke="none" />
        {muted ? <path d="M16 9.5l5 5M21 9.5l-5 5" /> : (
          <>
            <path d="M15.5 9.2a4 4 0 0 1 0 5.6" />
            <path d="M18 6.8a7.4 7.4 0 0 1 0 10.4" />
          </>
        )}
      </svg>
      <span>{label}</span>
    </button>
  )
}

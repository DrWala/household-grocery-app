import { useState } from 'react'
import { CodeEntry } from './CodeEntry'

/**
 * Landing page for the invite QR code (`/join#CODE`). It only shows the code and instructions;
 * it never contacts the server, so opening it cannot use up the code. An installed iPhone app does not
 * share Safari's login, so the person types the code into the installed app.
 */
export function Join({ code }: { code: string }) {
  const [inBrowser, setInBrowser] = useState(false)
  if (inBrowser) return <CodeEntry initialCode={code} onJoined={() => location.assign('/')} />
  if (!code) return <div className="join"><h1>No code in this link</h1><p>Ask the person who invited you to send the link or QR code again.</p></div>
  return (
    <div className="join">
      <h1>Join your household</h1>
      <p>Your code:</p>
      <p className="big-code">{code}</p>
      <h2>1. Add the app to your Home Screen</h2>
      <p><b>iPhone:</b> tap the Share button, then "Add to Home Screen".</p>
      <p><b>Android:</b> open the browser menu, then "Install app" or "Add to Home screen".</p>
      <h2>2. Open the app and type the code</h2>
      <p>The code works once, so keep this page until you have joined.</p>
      <button className="btn" onClick={() => setInBrowser(true)}>Continue in the browser</button>
    </div>
  )
}

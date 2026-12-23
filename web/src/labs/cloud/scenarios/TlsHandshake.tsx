/**
 * TLS 1.3 handshake (RFC 8446): full 1-RTT handshake, PSK resumption and
 * 0-RTT early data, plus certificate chain validation with failure toggles.
 * Message notation follows the RFC: {…} handshake-key encrypted,
 * […] application-key encrypted, (…) early-data key encrypted.
 */
import { useMemo, useState } from 'react'
import { StepControls, useStepper } from '../../../viz/kit.tsx'
import { ConfigPanel, ControlBar, KindLegend, Narration, NodeBox, Scenario, Seg, SeqDiagram, Tag, Toggle, type SeqMsg } from '../ui.tsx'

type Mode = 'full' | 'resume' | 'zero'
interface Msg extends SeqMsg { say: string; title: string }

const GO_TLS = `// Command tlsdemo serves HTTPS with TLS 1.3 only.
package main

import (
	"crypto/tls"
	"log"
	"net/http"
	"time"
)

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		// r.TLS describes the negotiated connection.
		log.Printf("%s, ALPN %q, resumed=%v",
			tls.VersionName(r.TLS.Version), r.TLS.NegotiatedProtocol, r.TLS.DidResume)
		w.Write([]byte("hello over TLS\\n"))
	})
	srv := &http.Server{
		Addr:              ":8443",
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
		TLSConfig:         &tls.Config{MinVersion: tls.VersionTLS13},
	}
	// fullchain.pem = leaf certificate followed by the intermediate(s).
	log.Fatal(srv.ListenAndServeTLS("fullchain.pem", "privkey.pem"))
}
`

interface Checks { expired: boolean; host: 'shop.example.com' | 'admin.example.com'; noIntermediate: boolean; untrusted: boolean }

function validate(c: Checks) {
  const rows: { label: string; ok: boolean; detail: string }[] = [
    { label: 'Chain builds to a trusted root', ok: !c.noIntermediate && !c.untrusted, detail: c.untrusted ? 'Issuer "Self-signed shop" is not in the trust store' : c.noIntermediate ? 'Server sent only the leaf; cannot link it to a root' : 'leaf → Example Intermediate R1 → Example Root X1 (trust store)' },
    { label: 'Signatures on each certificate verify', ok: !c.untrusted && !c.noIntermediate, detail: 'each certificate is signed by the next one up' },
    { label: 'Validity dates include now (2026-12-23)', ok: !c.expired, detail: c.expired ? 'leaf notAfter 2026-12-01: expired' : 'leaf valid 2026-10-01 → 2026-12-30' },
    { label: 'Hostname matches a SAN', ok: c.host === 'shop.example.com', detail: c.host === 'shop.example.com' ? 'SAN DNS:shop.example.com' : `SAN has shop.example.com, not ${c.host}` },
    { label: 'CertificateVerify proves the private key', ok: true, detail: 'signature over the handshake transcript with the leaf key' },
  ]
  const goErr = c.untrusted || c.noIntermediate
    ? 'tls: failed to verify certificate: x509: certificate signed by unknown authority'
    : c.expired
      ? 'tls: failed to verify certificate: x509: certificate has expired or is not yet valid: current time 2026-12-23T10:00:00Z is after 2026-12-01T00:00:00Z'
      : c.host !== 'shop.example.com'
        ? `tls: failed to verify certificate: x509: certificate is valid for shop.example.com, not ${c.host}`
        : ''
  const alert = c.untrusted || c.noIntermediate ? 'unknown_ca' : c.expired ? 'certificate_expired' : c.host !== 'shop.example.com' ? 'bad_certificate' : ''
  return { rows, ok: !goErr, goErr, alert }
}

function build(mode: Mode, chk: Checks, early: 'GET' | 'POST', replay: boolean): Msg[] {
  const v = validate(chk)
  const host = chk.host
  if (mode === 'full') {
    const m: Msg[] = [
      { from: 0, to: 1, label: 'ClientHello', detail: `key_share(x25519) · SNI ${host} · ALPN h2`, title: 'ClientHello (in the clear)', say: 'The client offers TLS 1.3 (supported_versions), cipher suites, signature algorithms, and already sends its ephemeral Diffie-Hellman public key (key_share), guessing the group the server will pick. SNI names the host so the server can choose the right certificate.' },
      { from: 1, to: 0, label: 'ServerHello', detail: 'key_share(x25519) · TLS_AES_128_GCM_SHA256', title: 'ServerHello: keys agreed', say: 'The server picks the cipher suite and returns its own key share. Both sides now compute the same (EC)DHE shared secret and derive handshake keys. Everything after this is encrypted.' },
      { from: 1, to: 0, label: '{EncryptedExtensions}', detail: 'ALPN: h2', kind: 'network', title: 'EncryptedExtensions', say: 'Negotiated extensions such as the application protocol (ALPN h2 = HTTP/2). Unlike TLS 1.2, this is already encrypted.' },
      { from: 1, to: 0, label: '{Certificate}', detail: 'leaf' + (chk.noIntermediate ? ' only (intermediate missing!)' : ' + intermediate'), kind: 'network', title: 'Certificate chain', say: 'The server sends its certificate chain: the leaf for the host, then the intermediate(s). The root is not sent: the client must already trust it.' },
      { from: 1, to: 0, label: '{CertificateVerify}', detail: 'signature over the transcript', kind: 'network', title: 'CertificateVerify', say: 'A signature, made with the leaf certificate\'s private key, over everything exchanged so far. It proves the server holds the key, and binds the certificate to this handshake.' },
      { from: 1, to: 0, label: '{Finished}', detail: 'MAC over the transcript', kind: 'network', title: 'Server Finished', say: 'A MAC over the whole handshake: proves nothing was tampered with. The server may already send application data ("0.5-RTT").' },
      { from: 0, to: 0, note: true, label: v.ok ? '✓ chain, dates, name, signature' : '✕ certificate rejected', detail: v.ok ? 'validation passed' : v.alert, kind: 'gate', title: 'Client validates the certificate', say: v.ok ? 'Chain to a trusted root, validity dates, hostname and the CertificateVerify signature all check out.' : `Validation fails: ${v.goErr}` },
    ]
    if (!v.ok) {
      m.push({ from: 0, to: 1, label: `alert: ${v.alert}`, detail: 'handshake aborted', kind: 'gate', title: 'Fatal alert', say: `The client sends a fatal alert and closes the connection. No HTTP request is ever sent. (Go's client sends bad_certificate for all verification failures; the alert shown is the most specific RFC 8446 alert.)` })
      return m
    }
    m.push(
      { from: 0, to: 1, label: '{Finished}', detail: 'client MAC over the transcript', kind: 'network', title: 'Client Finished', say: 'The client confirms the transcript. Both sides switch to application traffic keys. Total cost: 1 RTT on top of the TCP handshake.' },
      { from: 0, to: 1, label: '[GET / (HTTP/2)]', detail: 'application data', kind: 'req', title: 'Application data', say: 'The HTTP request is sent in the same flight as the client Finished. A full TLS 1.3 handshake adds one round trip (TLS 1.2 needed two).' },
      { from: 1, to: 0, label: '[NewSessionTicket]', detail: 'for resumption later', kind: 'state', title: 'Session ticket', say: 'After the handshake the server sends a ticket the client can present next time to resume (PSK) without the certificate exchange.' },
      { from: 1, to: 0, label: '[200 OK]', detail: 'application data', kind: 'req', title: 'Response', say: 'Encrypted with the server application traffic key.' },
    )
    return m
  }
  if (mode === 'resume') {
    return [
      { from: 0, to: 1, label: 'ClientHello', detail: 'key_share · pre_shared_key(ticket) · psk_dhe_ke', title: 'ClientHello with a PSK', say: 'The client presents the session ticket from an earlier connection (pre_shared_key) and still sends a key share, so the new keys have forward secrecy (psk_dhe_ke mode).' },
      { from: 1, to: 0, label: 'ServerHello', detail: 'key_share · pre_shared_key(selected)', title: 'ServerHello accepts the PSK', say: 'The server accepts the ticket. Keys are derived from the PSK and the fresh (EC)DHE secret.' },
      { from: 1, to: 0, label: '{EncryptedExtensions}', detail: 'ALPN: h2', kind: 'network', title: 'EncryptedExtensions', say: 'No Certificate or CertificateVerify: the server\'s identity was established in the original handshake and is bound to the ticket.' },
      { from: 1, to: 0, label: '{Finished}', detail: '', kind: 'network', title: 'Server Finished', say: 'Fewer bytes and no signature computation, but still 1 RTT.' },
      { from: 0, to: 1, label: '{Finished}', detail: '', kind: 'network', title: 'Client Finished', say: 'Handshake complete.' },
      { from: 0, to: 1, label: '[GET /]', detail: 'application data', kind: 'req', title: 'Request', say: 'Resumption saves CPU and bandwidth (no certificate chain, no signature) but not the round trip. 0-RTT saves the round trip.' },
      { from: 1, to: 0, label: '[200 OK]', detail: '', kind: 'req', title: 'Response', say: 'r.TLS.DidResume is true in a Go handler for this connection.' },
    ]
  }
  const req = early === 'GET' ? 'GET /products' : 'POST /checkout'
  const m: Msg[] = [
    { from: 0, to: 1, label: 'ClientHello', detail: 'early_data · key_share · pre_shared_key', title: 'ClientHello offering early data', say: 'With a ticket that allows early data, the client derives early traffic keys from the PSK alone.' },
    { from: 0, to: 1, label: `(${req})`, detail: '0-RTT application data', kind: 'req', title: '0-RTT request', say: `The request is sent immediately, in the first flight, encrypted with the early-data keys: zero round trips before the request.` },
    { from: 1, to: 0, label: 'ServerHello', detail: 'key_share · pre_shared_key', title: 'ServerHello', say: 'The handshake continues as for resumption.' },
    { from: 1, to: 0, label: '{EncryptedExtensions}', detail: 'early_data (accepted)', kind: 'network', title: 'Early data accepted', say: 'The server signals that it accepted the early data. It could also reject it, and the client would resend the request after the handshake.' },
    { from: 1, to: 0, label: '{Finished}', detail: '', kind: 'network', title: 'Server Finished', say: '' },
    { from: 1, to: 0, label: `[response to ${req}]`, detail: 'already processed', kind: 'req', title: 'Response', say: 'The server answered the early request before the client even finished the handshake.' },
    { from: 0, to: 1, label: '(EndOfEarlyData)', detail: '', kind: 'network', title: 'EndOfEarlyData', say: 'Marks the end of the 0-RTT data.' },
    { from: 0, to: 1, label: '{Finished}', detail: '', kind: 'network', title: 'Client Finished', say: 'Handshake complete.' },
  ]
  if (replay) {
    m.push({ from: 1, to: 1, note: true, label: `replayed (${req}) arrives`, detail: early === 'GET' ? 'served again: harmless' : 'executed twice!', kind: 'gate', title: 'Replay attack', say: early === 'GET' ? 'An attacker who recorded the first flight re-sends it. Early data has no protection against replay across connections. A safe, idempotent GET just returns the page again.' : 'An attacker re-sends the recorded first flight: the server processes POST /checkout a second time. This is why servers must only accept idempotent requests as early data, or reject them (HTTP 425 Too Early, RFC 8470).' })
  }
  return m
}

export default function TlsHandshake() {
  const [mode, setMode] = useState<Mode>('full')
  const [expired, setExpired] = useState(false)
  const [host, setHost] = useState<Checks['host']>('shop.example.com')
  const [noIntermediate, setNoInt] = useState(false)
  const [untrusted, setUntrusted] = useState(false)
  const [early, setEarly] = useState<'GET' | 'POST'>('POST')
  const [replay, setReplay] = useState(true)
  const chk: Checks = { expired, host, noIntermediate, untrusted }
  const v = validate(chk)
  const msgs = useMemo(() => build(mode, { expired, host, noIntermediate, untrusted }, early, replay), [mode, expired, host, noIntermediate, untrusted, early, replay])
  const s = useStepper(msgs.length, 1600)
  const cur = msgs[Math.min(s.index, msgs.length - 1)]
  const rtts = mode === 'zero' ? '0 RTT before the request' : mode === 'full' && !v.ok ? 'aborted: no request sent' : '1 RTT before the request'

  const openssl = `# Inspect a real TLS 1.3 handshake and certificate chain
$ openssl s_client -connect ${host}:443 -servername ${host} -tls1_3 -showcerts </dev/null
# look for: "New, TLSv1.3, Cipher is ...", the chain (0 s: = leaf),
# and "Verify return code: 0 (ok)"

$ curl -sv https://${host}/ -o /dev/null 2>&1 | grep -E 'TLS|ALPN|subject|expire'

# Check dates and names of a certificate file
$ openssl x509 -in fullchain.pem -noout -subject -issuer -dates -ext subjectAltName`

  return (
    <Scenario
      title="TLS 1.3 handshake and certificate validation"
      intro={<>How a client and server agree on keys and prove the server's identity in one round trip (RFC 8446). Notation: <code>{'{…}'}</code> encrypted with handshake keys, <code>[…]</code> with application keys, <code>(…)</code> with 0-RTT early-data keys.</>}
      controls={
        <div className="space-y-2">
          <ControlBar>
            <Seg label="Handshake" value={mode} onChange={setMode} options={[{ value: 'full', label: 'Full (1-RTT)' }, { value: 'resume', label: 'Resumption (PSK)' }, { value: 'zero', label: '0-RTT early data' }]} />
          </ControlBar>
          {mode === 'full' && (
            <ControlBar>
              <Seg label="Connect to" value={host} onChange={setHost} options={[{ value: 'shop.example.com', label: 'shop.example.com' }, { value: 'admin.example.com', label: 'admin.example.com' }]} />
              <Toggle label="Leaf expired" checked={expired} onChange={setExpired} />
              <Toggle label="Server omits intermediate" checked={noIntermediate} onChange={setNoInt} />
              <Toggle label="Self-signed (untrusted)" checked={untrusted} onChange={setUntrusted} />
            </ControlBar>
          )}
          {mode === 'zero' && (
            <ControlBar>
              <Seg label="Early request" value={early} onChange={setEarly} options={[{ value: 'GET', label: 'GET /products' }, { value: 'POST', label: 'POST /checkout' }]} />
              <Toggle label="Attacker replays the first flight" checked={replay} onChange={setReplay} />
            </ControlBar>
          )}
          <StepControls s={s} label="Handshake steps" />
        </div>
      }
      main={
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-2">
            <Tag tone="info" icon="⏱">{rtts}</Tag>
            {mode === 'full' && (v.ok ? <Tag tone="ok">certificate valid</Tag> : <Tag tone="err">certificate invalid: {v.alert}</Tag>)}
            <span className="text-ink-3">(plus 1 RTT for the TCP handshake; QUIC merges both)</span>
          </div>
          <Narration title={cur.title} tone={cur.label.startsWith('alert') || (cur.note && cur.label.includes('twice')) || cur.detail?.includes('twice') ? 'err' : undefined}>{cur.say}</Narration>
          <SeqDiagram actors={['client', 'server']} msgs={msgs} upto={s.index} ariaLabel={`TLS 1.3 ${mode} handshake, ${msgs.length} messages`} rowH={38} />
          {mode === 'full' && (
            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-ink-3">Certificate chain</div>
              <div className="grid gap-2 @xl:grid-cols-3">
                <NodeBox kind="artifact" title={untrusted ? 'CN=shop (self-signed)' : 'leaf: shop.example.com'} sub={<>SAN DNS:shop.example.com<br />{expired ? 'notAfter 2026-12-01' : 'valid to 2026-12-30'}<br />issuer: {untrusted ? 'itself' : 'Example Intermediate R1'}</>} status={expired ? <Tag tone="err">expired</Tag> : host !== 'shop.example.com' ? <Tag tone="err">name ≠ {host}</Tag> : <Tag tone="ok">ok</Tag>} />
                <NodeBox kind="artifact" dashed={noIntermediate || untrusted} dim={noIntermediate || untrusted} title="intermediate: Example Intermediate R1" sub={<>issuer: Example Root X1<br />{noIntermediate ? 'NOT SENT by the server' : 'sent by the server'}</>} status={noIntermediate ? <Tag tone="err">missing</Tag> : untrusted ? <Tag tone="muted">unused</Tag> : <Tag tone="ok">ok</Tag>} />
                <NodeBox kind="gate" dim={untrusted} title="root: Example Root X1" sub={<>self-signed, in the client's trust store<br />never sent over the wire</>} status={untrusted ? <Tag tone="muted">unused</Tag> : <Tag tone="ok" icon="⚿">trusted</Tag>} />
              </div>
              <ul className="space-y-0.5 text-xs" aria-label="Validation checks">
                {v.rows.map((r) => (
                  <li key={r.label} className="flex flex-wrap gap-x-2">
                    <Tag tone={r.ok ? 'ok' : 'err'}>{r.ok ? 'pass' : 'fail'}</Tag>
                    <span className="text-ink">{r.label}</span>
                    <span className="text-ink-3">{r.detail}</span>
                  </li>
                ))}
              </ul>
              {!v.ok && <p className="break-words rounded-md border border-err/40 bg-err/5 px-2 py-1 font-mono text-[11px] text-err">Go client error: {v.goErr}</p>}
            </div>
          )}
        </>
      }
      side={
        <ConfigPanel
          files={[
            { name: 'openssl', lang: 'shell', code: openssl },
            { name: 'main.go', lang: 'go', code: GO_TLS, mark: GO_TLS.split('\n').flatMap((l, i) => (l.includes('TLSConfig') || l.includes('ListenAndServeTLS') || l.includes('fullchain') ? [i + 1] : [])), note: <>Compiles and runs with Go 1.27 (tested with a self-signed cert: logs <code>TLS 1.3, ALPN "h2"</code>). Go negotiates HTTP/2 over TLS automatically via ALPN.</> },
          ]}
        />
      }
      legend={<KindLegend kinds={[{ kind: 'req', label: 'handshake / app data' }, { kind: 'network', label: 'encrypted handshake message' }, { kind: 'gate', label: 'check / alert' }, { kind: 'artifact', label: 'certificate' }]} />}
      guide={[
        { try: 'Step through the full handshake.', observe: 'Only ClientHello and ServerHello are in the clear; the certificate is encrypted.', why: 'TLS 1.3 sends key shares in the first flight, so keys are agreed after one round trip and the rest of the handshake is private.' },
        { try: <>Choose <b>Connect to admin.example.com</b>.</>, observe: 'Validation fails on the hostname even though the chain is fine.', why: 'A valid certificate for another name proves nothing about this server. The SAN list must contain the exact host (or a matching wildcard).' },
        { try: <>Tick <b>Server omits intermediate</b>.</>, observe: 'unknown authority: the client cannot connect the leaf to a trusted root.', why: 'The server must send the full chain (fullchain.pem). Some browsers paper over this by fetching intermediates; Go, curl and most API clients do not.' },
        { try: <>Switch to <b>0-RTT early data</b> with POST /checkout and the replay toggle on.</>, observe: 'The replayed flight executes the POST a second time.', why: 'Early data has no replay protection across connections (RFC 8446 §8). Only send idempotent requests as 0-RTT; servers can answer 425 Too Early.' },
      ]}
      assumptions={
        <ul>
          <li>Message order and contents follow RFC 8446 §2; optional messages (HelloRetryRequest, CertificateRequest for mutual TLS, compatibility-mode ChangeCipherSpec) are omitted.</li>
          <li>Certificates, names and dates are fictional; "today" is fixed at 2026-12-23. Revocation (OCSP/CRL) and Certificate Transparency checks are not shown.</li>
          <li>Alert names are the most specific RFC 8446 alerts; real clients vary (Go sends <code>bad_certificate</code> for every verification failure).</li>
          <li>Go's <code>crypto/tls</code> supports resumption; it supports 0-RTT only for QUIC connections and declines early data on TLS over TCP.</li>
        </ul>
      }
      docs={[
        { label: 'RFC 8446: TLS 1.3', url: 'https://www.rfc-editor.org/rfc/rfc8446' },
        { label: 'RFC 8446 §8: 0-RTT and anti-replay', url: 'https://www.rfc-editor.org/rfc/rfc8446#section-8' },
        { label: 'RFC 5280: X.509 certificate path validation', url: 'https://www.rfc-editor.org/rfc/rfc5280' },
        { label: 'RFC 8470: Using early data in HTTP (425 Too Early)', url: 'https://www.rfc-editor.org/rfc/rfc8470' },
        { label: 'Go crypto/tls', url: 'https://pkg.go.dev/crypto/tls' },
        { label: 'openssl s_client', url: 'https://docs.openssl.org/master/man1/openssl-s_client/' },
      ]}
    />
  )
}

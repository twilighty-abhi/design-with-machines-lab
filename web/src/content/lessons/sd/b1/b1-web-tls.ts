import type { Lesson } from '../../../../types/content.ts'

export const lesson: Lesson = {
	id: 'b1-web-tls',
	moduleId: 'b1-m3-web',
	title: 'TLS and HTTPS',
	minutes: 14,
	glossary: ['sd-tls', 'sd-mtls', 'sd-http3-quic', 'sd-tcp'],
	objectives: [
		'State what TLS guarantees (confidentiality, integrity, server authentication) and what it does not hide',
		'Walk through the TLS 1.3 handshake and count its round trips',
		'Explain certificate chains, trust roots and hostname verification',
		'Configure Go TLS clients and servers safely and decide where to terminate TLS',
	],
	skills: ['networking', 'security'],
	intro: `**TLS** (Transport Layer Security, [RFC 8446](https://www.rfc-editor.org/rfc/rfc8446) for version 1.3) turns a plain byte stream into a secure channel. **HTTPS** is simply HTTP sent through TLS. TLS gives three guarantees:

- **Confidentiality**: an eavesdropper on the path sees encrypted bytes, not your requests.
- **Integrity**: tampering with bytes in flight is detected and the connection fails.
- **Authentication**: the client verifies — with a **certificate** signed by an authority it trusts — that it is talking to the server for the name it asked for, not an impostor. (Mutual TLS also authenticates the client.)

It costs a **handshake** before application data: in TLS 1.3, one round trip on top of TCP's own handshake; and some CPU for public-key operations and encryption, which modern hardware makes small. What TLS does **not** hide: the IP addresses, the approximate size and timing of traffic, and (unless Encrypted Client Hello is used) the server name in the handshake.`,
	analogy: `A **sealed, signed courier pouch**. Before handing over anything, you check the courier's ID badge against a list of agencies you trust and confirm it names the company you called (certificate + hostname check). Then you agree on a lock only the two of you can open (key exchange). From then on, everything travels in the locked pouch: people along the route can see a pouch going from A to B and how big it is, but not what is inside — and they can't swap the contents without the seal breaking.`,
	visual: {
		spec: { kind: 'net', props: { scenario: 'tls-handshake' } },
		caption: `Step through a TLS 1.3 handshake on top of a TCP connection: ClientHello with key shares, the server's reply carrying its certificate and Finished, and the client's Finished with the first request — one round trip. Compare with TLS 1.2's two. A **model**: message contents are simplified.`,
	},
	internals: `### The TLS 1.3 handshake (1 RTT)
1. **ClientHello**: supported versions and cipher suites, a random value, the server name (SNI), ALPN protocols (\`h2\`, \`http/1.1\`) and — the key change from 1.2 — **key shares** for the key exchanges it guesses the server will pick.
2. **ServerHello** + the rest of the server's flight: the server picks parameters, sends its key share; both sides can now derive handshake keys, so everything after ServerHello is **encrypted**: EncryptedExtensions (e.g. the chosen ALPN protocol), **Certificate**, **CertificateVerify** (a signature proving it holds the certificate's private key) and **Finished**.
3. **Client Finished** — and the client can send the HTTP request in the same flight.

So a new HTTPS connection costs **TCP 1 RTT + TLS 1 RTT** before the request is sent. TLS 1.2 needed 2 RTTs for a full handshake. TLS 1.3 also supports **0-RTT** early data on resumption, at the price of possible **replay** — only safe for idempotent requests (RFC 8446 §8). QUIC (HTTP/3) folds the TLS 1.3 handshake into its own, giving 1 RTT total.

### Key exchange and encryption
An ephemeral (EC)DHE key exchange gives **forward secrecy**: stealing the server's certificate key later does not decrypt past sessions. TLS 1.3 removed static-RSA key exchange and old ciphers; the remaining suites are AEADs (AES-GCM, ChaCha20-Poly1305). Go enables the hybrid post-quantum key exchange **X25519MLKEM768** by default since Go 1.24 — which is what the example negotiates.

### Certificates and trust
A certificate binds a public key to names (the **Subject Alternative Name** list) and is signed by a **certificate authority**. The server sends its leaf plus intermediates; the client builds a chain to a **root** in its trust store, checks validity dates, and checks that the requested hostname matches a SAN. Fail any step and the handshake fails. Public CAs log issued certificates in Certificate Transparency logs, and automated issuance via ACME ([RFC 8555](https://www.rfc-editor.org/rfc/rfc8555), used by Let's Encrypt) made short-lived certificates the norm.

### In Go (\`crypto/tls\`)
- Default \`MinVersion\` is TLS 1.2 for clients and servers; TLS 1.3 is preferred when both sides support it. TLS 1.3 cipher suites are not configurable — Go picks safe ones ([Go blog: Automatic cipher suite ordering](https://go.dev/blog/tls-cipher-suites)).
- \`net/http\` servers started with \`ListenAndServeTLS\` negotiate HTTP/2 automatically via ALPN.
- \`ConnectionState()\` reports the negotiated version, ALPN protocol, peer certificates and (Go 1.25+) \`CurveID\`.`,
	architecture: {
		spec: {
			kind: 'arch',
			props: {
				title: 'Where TLS is terminated',
				design: {
					nodes: [
						{ id: 'c', kind: 'client', label: 'Browser', x: 90, y: 300 },
						{ id: 'lb', kind: 'load-balancer', label: 'Load balancer (public cert)', x: 360, y: 300, config: { tls: 'terminates TLS 1.3', certificate: 'api.example.com (ACME-renewed)' } },
						{ id: 'api', kind: 'go-service', label: 'Go API', x: 640, y: 200, replicas: 3, config: { tls: 'mTLS with internal CA' } },
						{ id: 'db', kind: 'postgres', label: 'PostgreSQL', x: 880, y: 200, config: { sslmode: 'verify-full' } },
						{ id: 'pay', kind: 'external-api', label: 'Payment provider', x: 880, y: 440 },
					],
					edges: [
						{ id: 'e1', from: 'c', to: 'lb', protocol: 'https', label: 'public TLS' },
						{ id: 'e2', from: 'lb', to: 'api', protocol: 'https', label: 're-encrypted (mTLS)' },
						{ id: 'e3', from: 'api', to: 'db', protocol: 'sql', label: 'TLS' },
						{ id: 'e4', from: 'api', to: 'pay', protocol: 'https', label: 'verify their cert' },
					],
					flows: [
						{
							id: 'f1',
							name: 'Checkout',
							steps: [
								{ edge: 'e1', note: 'Handshake with the public certificate; ALPN picks h2.' },
								{ edge: 'e2', note: 'Inside the network, a separate TLS session authenticated with internal certificates.' },
								{ edge: 'e4', note: 'Outbound: the Go client verifies the provider\'s certificate against system roots.' },
								{ edge: 'e4', reverse: true },
								{ edge: 'e2', reverse: true },
								{ edge: 'e1', reverse: true },
							],
						},
					],
				},
			},
		},
		caption: `TLS is per hop. Terminating at the load balancer centralizes certificates and lets it route by HTTP; re-encrypting (or mTLS) behind it keeps traffic protected inside the network. Every client side of a hop must verify the server.`,
	},
	tradeoffs: `- **Terminate at the edge only**: simplest; the LB holds the certificates and sees plaintext HTTP for routing. But traffic inside your network is unencrypted — acceptable only if you trust that network, which zero-trust designs don't.
- **Re-encrypt / mTLS internally**: protects internal hops and authenticates services to each other, at the cost of certificate distribution and rotation (service meshes automate it).
- **TLS passthrough (L4)**: the backend terminates TLS itself; end-to-end encryption, but the load balancer can't see HTTP to route or retry.
- **0-RTT**: saves a round trip on resumption, but early data can be replayed — enable only for idempotent requests, or not at all.
- **Certificate lifetime**: shorter is safer (less exposure if a key leaks) but **requires automation**; manual renewal of long-lived certificates is a classic cause of outages.`,
	example: {
		code: `package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"fmt"
	"io"
	"math/big"
	"time"
)

// selfSigned creates a throwaway certificate for "localhost".
// Real servers get theirs from a CA such as Let's Encrypt.
func selfSigned() (tls.Certificate, *x509.CertPool) {
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "localhost"},
		DNSNames:     []string{"localhost"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, _ := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	leaf, _ := x509.ParseCertificate(der)
	pool := x509.NewCertPool()
	pool.AddCert(leaf)
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}, pool
}

func dial(addr string, cfg *tls.Config) {
	conn, err := tls.Dial("tcp", addr, cfg)
	if err != nil {
		fmt.Println("handshake failed:", err)
		return
	}
	defer conn.Close()
	st := conn.ConnectionState()
	fmt.Println("version:", tls.VersionName(st.Version))
	fmt.Println("key exchange:", st.CurveID)
	fmt.Println("ALPN:", st.NegotiatedProtocol)
	fmt.Println("server cert for:", st.PeerCertificates[0].DNSNames)
	msg, _ := io.ReadAll(conn)
	fmt.Printf("app data: %q\\n", msg)
}

func main() {
	cert, roots := selfSigned()
	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{
		Certificates: []tls.Certificate{cert},
		NextProtos:   []string{"h2", "http/1.1"},
	})
	if err != nil {
		panic(err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				if err := c.(*tls.Conn).Handshake(); err != nil {
					return
				}
				io.WriteString(c, "hello over TLS")
			}()
		}
	}()

	fmt.Println("1) trusted root, correct name")
	dial(ln.Addr().String(), &tls.Config{RootCAs: roots, ServerName: "localhost", NextProtos: []string{"h2", "http/1.1"}})
	fmt.Println("2) wrong server name")
	dial(ln.Addr().String(), &tls.Config{RootCAs: roots, ServerName: "bank.example"})
	fmt.Println("3) unknown CA (system roots only)")
	dial(ln.Addr().String(), &tls.Config{ServerName: "localhost"})
}
`,
		runnable: true,
		expectedOutput: `1) trusted root, correct name
version: TLS 1.3
key exchange: X25519MLKEM768
ALPN: h2
server cert for: [localhost]
app data: "hello over TLS"
2) wrong server name
handshake failed: tls: failed to verify certificate: x509: certificate is valid for localhost, not bank.example
3) unknown CA (system roots only)
handshake failed: tls: failed to verify certificate: x509: certificate signed by unknown authority`,
	},
	walkthrough: [
		{ lines: [16, 34], text: 'Create a throwaway ECDSA key and a self-signed certificate for `localhost`, and a cert pool containing it. In production a CA signs the certificate and clients already trust the CA\'s root; here we play both roles.' },
		{ lines: [52, 76], text: 'A TLS server on loopback: `tls.Listen` wraps a TCP listener. It offers ALPN protocols `h2` and `http/1.1`. Each connection completes the handshake, then writes application data — encrypted on the wire.' },
		{ lines: [36, 50], text: '`tls.Dial` = TCP handshake + TLS handshake. On success, `ConnectionState` shows what was negotiated: TLS 1.3, the hybrid post-quantum key exchange X25519MLKEM768 (Go\'s default since 1.24), ALPN `h2`, and the certificate\'s names.' },
		{ lines: [78, 79], text: 'Case 1: the client trusts our root and asks for `localhost` — the name in the certificate. Everything verifies.' },
		{ lines: [80, 81], text: 'Case 2: same trusted root, but the client expects `bank.example`. The certificate is genuine but **for a different name**, so hostname verification fails. This check is what stops an attacker with *some* valid certificate from impersonating *your* server.' },
		{ lines: [82, 83], text: 'Case 3: no `RootCAs`, so the system trust store is used — which doesn\'t contain our self-signed root: "certificate signed by unknown authority". Both failures happen **before** any application data is exchanged.' },
	],
	failureExperiment: {
		instructions: `Modify the example and observe each failure (all real TLS on loopback):

1. **Expired certificate**: set \`NotAfter: time.Now().Add(-time.Minute)\` in \`selfSigned\`. Case 1 now fails with \`x509: certificate has expired or is not yet valid\`. Expired certificates are one of the most common causes of HTTPS outages — automate renewal and alert on expiry dates.
2. **Version mismatch**: give the server \`MinVersion: tls.VersionTLS13\` and case 1's client \`MaxVersion: tls.VersionTLS12\`. The handshake fails with a protocol-version error: no common version.
3. **The tempting "fix"**: add \`InsecureSkipVerify: true\` to case 2's config. It "works" — and now an attacker on the path could present *any* certificate. You have kept the encryption and thrown away the authentication, which is the part that makes encryption meaningful.
4. **ALPN**: remove \`NextProtos\` from the client in case 1. \`ALPN:\` prints empty: without ALPN a Go HTTP client and server would fall back to HTTP/1.1.`,
	},
	production: `- **Automate certificates** (ACME / Let's Encrypt, cloud certificate managers, cert-manager in Kubernetes) and **monitor expiry** of every certificate you depend on, including internal and third-party ones.
- **Never ship \`InsecureSkipVerify: true\`**. For private CAs, load the CA into \`RootCAs\`.
- **Handshake cost shows up in tail latency** and CPU: reuse connections (keep-alive, pools), enable session resumption (Go clients can set \`ClientSessionCache\`), and terminate close to users.
- **Use HSTS** on public sites so browsers never try plain HTTP.
- **Protect private keys**: least-privilege file permissions or a KMS/HSM; rotate on compromise.
- **Internal traffic**: decide deliberately between edge-only termination, re-encryption and mTLS (often via a service mesh).`,
	mistakes: [
		{
			title: 'Disabling certificate verification',
			wrong: `tr := &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}}`,
			right: `pool := x509.NewCertPool()
pool.AppendCertsFromPEM(internalCAPEM) // trust your private CA explicitly
tr := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool, MinVersion: tls.VersionTLS12}}`,
			explanation: 'With verification off, any machine on the path can impersonate the server and read everything. The traffic is encrypted — to the attacker. Trust the specific CA instead.',
		},
		{
			title: 'Confusing encryption with authentication',
			explanation: 'A self-signed certificate that clients accept blindly gives encryption without knowing **who** you are talking to. The certificate chain and hostname check are the security; encryption alone is not.',
		},
		{
			title: 'Letting certificates expire',
			explanation: 'Certificates have hard expiry dates and clients reject expired ones with no grace period. Manual renewal processes fail eventually. Automate renewal and alert well before expiry.',
		},
	],
	bestPractices: [
		'Verify certificates always; trust private CAs explicitly with `RootCAs` instead of skipping verification.',
		'Keep Go\'s defaults (TLS 1.2 minimum, TLS 1.3 preferred, automatic cipher suite selection) unless you have a documented reason.',
		'Automate certificate issuance and renewal; monitor expiry.',
		'Reuse connections and enable session resumption to amortize handshakes.',
		'Decide TLS termination per hop and document it in your architecture.',
	],
	quiz: [
		{
			kind: 'mcq',
			prompt: 'A client opens a brand-new HTTPS connection (TCP + TLS 1.3, no resumption). How many round trips before it can send the HTTP request?',
			options: ['0', '1', '2', '3'],
			answer: 2,
			explanation: 'One RTT for the TCP handshake, one for the TLS 1.3 handshake; the request goes out with the client\'s Finished. TLS 1.2 needed 3 in total; QUIC (HTTP/3) needs 1.',
		},
		{
			kind: 'mcq',
			prompt: 'Which of these does HTTPS (without Encrypted Client Hello) **not** hide from someone on the network path?',
			options: ['The URL path and query', 'Request and response headers', 'The server\'s hostname (SNI) and IP address', 'The response body'],
			answer: 2,
			explanation: 'The path, headers and body are inside the encrypted channel. The IP addresses are visible in packet headers, and SNI is sent in the clear in the ClientHello unless ECH is used.',
		},
		{
			kind: 'predict',
			prompt: 'TLS versions are 16-bit numbers on the wire. What does this print?',
			code: `package main

import (
	"crypto/tls"
	"fmt"
)

func main() {
	for _, v := range []uint16{tls.VersionTLS12, tls.VersionTLS13} {
		fmt.Printf("%#04x %s\\n", v, tls.VersionName(v))
	}
}
`,
			answer: `0x0303 TLS 1.2
0x0304 TLS 1.3`,
			explanation: 'TLS 1.2 is wire version 0x0303 and TLS 1.3 is 0x0304 (a legacy of SSL 3.0 being 0x0300). `tls.VersionName` turns them into readable names.',
		},
		{
			kind: 'findbug',
			prompt: 'This client for a payments API passes all tests. Click the line that is a security bug.',
			code: `package main

import (
	"crypto/tls"
	"net/http"
	"time"
)

func newPaymentsClient() *http.Client {
	tr := &http.Transport{
		TLSClientConfig: &tls.Config{
			MinVersion:         tls.VersionTLS12,
			InsecureSkipVerify: true,
		},
		IdleConnTimeout: 90 * time.Second,
	}
	return &http.Client{Transport: tr, Timeout: 10 * time.Second}
}
`,
			bugLines: [13],
			explanation: '`InsecureSkipVerify: true` disables certificate chain and hostname verification, so a man-in-the-middle can impersonate the payments API. Remove it; if the API uses a private CA, put that CA in `RootCAs`.',
		},
	],
	exercises: [
		{
			id: 'b1-tls-client-config',
			title: 'A safe TLS client configuration',
			kind: 'debug',
			difficulty: 'easy',
			prompt: `\`ClientConfig\` currently returns a configuration that connects to anything — including an attacker. Fix it so that it:

- trusts **only** the given \`roots\` (\`RootCAs\`),
- verifies the certificate for \`serverName\` (\`ServerName\`),
- refuses versions older than TLS 1.2 (\`MinVersion\`),
- and does **not** skip verification.

The tests start a real TLS server on loopback and check that the right name succeeds with TLS 1.3, and that a wrong name or an untrusted root fail the handshake.`,
			starter: `package main

import (
	"crypto/tls"
	"crypto/x509"
	"fmt"
)

// ClientConfig returns a TLS client configuration that trusts only roots,
// verifies the server's certificate for serverName, and refuses anything
// older than TLS 1.2.
func ClientConfig(roots *x509.CertPool, serverName string) *tls.Config {
	// TODO: this "works" against any server — and any attacker. Fix it.
	return &tls.Config{InsecureSkipVerify: true}
}

func main() {
	cfg := ClientConfig(x509.NewCertPool(), "api.internal")
	fmt.Println(cfg.ServerName, cfg.InsecureSkipVerify, tls.VersionName(cfg.MinVersion))
}
`,
			solution: `package main

import (
	"crypto/tls"
	"crypto/x509"
	"fmt"
)

// ClientConfig returns a TLS client configuration that trusts only roots,
// verifies the server's certificate for serverName, and refuses anything
// older than TLS 1.2.
func ClientConfig(roots *x509.CertPool, serverName string) *tls.Config {
	return &tls.Config{
		RootCAs:    roots,
		ServerName: serverName,
		MinVersion: tls.VersionTLS12,
		NextProtos: []string{"h2", "http/1.1"},
	}
}

func main() {
	cfg := ClientConfig(x509.NewCertPool(), "api.internal")
	fmt.Println(cfg.ServerName, cfg.InsecureSkipVerify, tls.VersionName(cfg.MinVersion))
}
`,
			hints: [
				'Delete `InsecureSkipVerify: true` — its zero value (false) is what you want.',
				'Set `RootCAs: roots` and `ServerName: serverName`; Go then checks the chain and the hostname during the handshake.',
				'`MinVersion: tls.VersionTLS12` documents the floor explicitly (it is also Go\'s default).',
			],
			check: {
				type: 'test',
				testCode: `package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"math/big"
	"strings"
	"testing"
	"time"
)

// newServer starts a TLS server on loopback with a fresh self-signed certificate for name.
func newServer(t *testing.T, name string) (addr string, roots *x509.CertPool) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: name},
		DNSNames:     []string{name},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	leaf, _ := x509.ParseCertificate(der)
	roots = x509.NewCertPool()
	roots.AddCert(leaf)
	ln, err := tls.Listen("tcp", "127.0.0.1:0", &tls.Config{
		Certificates: []tls.Certificate{{Certificate: [][]byte{der}, PrivateKey: key, Leaf: leaf}},
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() {
				c.(*tls.Conn).Handshake()
				c.Close()
			}()
		}
	}()
	return ln.Addr().String(), roots
}

func TestConfigFields(t *testing.T) {
	roots := x509.NewCertPool()
	cfg := ClientConfig(roots, "api.internal")
	if cfg == nil {
		t.Fatal("ClientConfig returned nil")
	}
	if cfg.InsecureSkipVerify {
		t.Fatal("InsecureSkipVerify must be false: it disables certificate and hostname checks")
	}
	if cfg.RootCAs != roots {
		t.Error("RootCAs must be the pool passed in")
	}
	if cfg.ServerName != "api.internal" {
		t.Errorf("ServerName = %q, want api.internal", cfg.ServerName)
	}
	if cfg.MinVersion < tls.VersionTLS12 {
		t.Errorf("MinVersion = %s, want at least TLS 1.2", tls.VersionName(cfg.MinVersion))
	}
}

func TestHandshake(t *testing.T) {
	addr, roots := newServer(t, "api.internal")

	conn, err := tls.Dial("tcp", addr, ClientConfig(roots, "api.internal"))
	if err != nil {
		t.Fatalf("handshake with the right name and root failed: %v", err)
	}
	if v := conn.ConnectionState().Version; v != tls.VersionTLS13 {
		t.Errorf("negotiated %s, want TLS 1.3", tls.VersionName(v))
	}
	conn.Close()

	_, err = tls.Dial("tcp", addr, ClientConfig(roots, "evil.example"))
	if err == nil || !strings.Contains(err.Error(), "certificate is valid for api.internal") {
		t.Errorf("wrong server name: err = %v, want a hostname verification error", err)
	}

	_, err = tls.Dial("tcp", addr, ClientConfig(x509.NewCertPool(), "api.internal"))
	if err == nil || !strings.Contains(err.Error(), "unknown authority") {
		t.Errorf("untrusted root: err = %v, want an unknown-authority error", err)
	}
}
`,
			},
			expectedOutputDescription: 'A correct config verifies `api.internal` against the test root over TLS 1.3 and rejects the wrong name and an untrusted root.',
		},
	],
	realWorld: `- The IETF's summary of what changed in TLS 1.3 — the 1-RTT handshake, removal of legacy algorithms, encrypting more of the handshake — is in [TLS 1.3 (IETF blog)](https://www.ietf.org/blog/tls13/).
- **Let's Encrypt** issues certificates automatically using the ACME protocol, which made HTTPS-by-default practical for most sites ([How It Works](https://letsencrypt.org/how-it-works/)).
- [Certificate Transparency](https://certificate.transparency.dev/) logs let domain owners detect certificates issued for their names.
- Go's TLS stack enables the post-quantum hybrid key exchange X25519MLKEM768 by default since Go 1.24 ([Go 1.24 release notes](https://go.dev/doc/go1.24)).`,
	goConnection: {
		lessons: ['l3-http-server-config', 'l3-http-client-production', 'l3-http-testing-handlers', 'l2-errors-wrapping'],
		note: `In Go, TLS is a wrapper around \`net.Conn\`: \`tls.Dial\`/\`tls.Listen\` or \`http.Server.ListenAndServeTLS\` and \`http.Transport.TLSClientConfig\`. \`httptest.NewTLSServer\` gives tests a real HTTPS server with a client that trusts it. Handshake failures arrive as wrapped errors (\`*tls.CertificateVerificationError\`) you can inspect with \`errors.As\`.`,
	},
	summary: [
		'TLS provides confidentiality, integrity and server authentication; IPs, traffic shape and (without ECH) SNI stay visible.',
		'TLS 1.3 needs one round trip on top of TCP (TLS 1.2 needed two); QUIC combines both into one.',
		'Authentication = a certificate chain to a trusted root + a hostname match; skipping it voids the security.',
		'Forward secrecy comes from ephemeral key exchange; Go defaults to the hybrid post-quantum X25519MLKEM768 (Go 1.24+).',
		'Automate certificates, monitor expiry, reuse connections, and decide termination per hop.',
	],
	furtherReading: [
		{ title: 'RFC 8446: TLS 1.3', url: 'https://www.rfc-editor.org/rfc/rfc8446', kind: 'spec' },
		{ title: 'crypto/tls package', url: 'https://pkg.go.dev/crypto/tls', kind: 'package' },
		{ title: 'Go blog: Automatic cipher suite ordering in crypto/tls', url: 'https://go.dev/blog/tls-cipher-suites', kind: 'blog' },
		{ title: 'MDN: Transport Layer Security', url: 'https://developer.mozilla.org/en-US/docs/Web/Security/Transport_Layer_Security', kind: 'official' },
		{ title: 'Let\'s Encrypt: How It Works', url: 'https://letsencrypt.org/how-it-works/', kind: 'official' },
	],
	thinking: {
		model: 'TLS gives you a sealed, tamper-evident envelope addressed to someone whose ID card (the certificate chain) you checked against a short list of issuers you trust. The envelope is worthless if you skip the ID check, because then you may be sealing it for an attacker.',
		questions: [
			'Who is authenticated here: only the server, or the client too (mTLS)?',
			'Does the client verify the chain to a trusted root and check the hostname?',
			'Where is TLS terminated, and is the hop behind the terminator trusted or encrypted again?',
			'When does each certificate expire, and what renews it automatically?',
			'What is still visible to an observer: IPs, timing, sizes, and the SNI name?',
		],
		approach: [
			'Draw every hop and mark which ones are encrypted and where keys live.',
			'For each TLS endpoint, name its certificate source, renewal method and expiry alert.',
			'Use the Go defaults: no `InsecureSkipVerify`, minimum TLS 1.2 or 1.3, a custom `RootCAs` pool for private CAs.',
			'Count handshake round trips and remove them with connection reuse and session resumption.',
			'Test failure: expired certificate, wrong hostname, unknown CA. Each must fail loudly.',
		],
		rulesOfThumb: [
			'Never ship `InsecureSkipVerify: true`; for an internal CA, add that CA to `RootCAs` instead.',
			'Every certificate needs automated renewal and an alert well before expiry; expiry outages are among the most common and most avoidable.',
			'Terminate at the edge for simplicity, re-encrypt inside when the network is shared or compliance demands it.',
			'TLS hides content, not the fact you connected or roughly how much you sent.',
		],
		misconceptions: [
			{ myth: 'Encrypted means secure.', reality: 'Encryption without authentication protects you only from passive eavesdroppers; an active man in the middle can still read everything if the client does not verify the certificate.' },
			{ myth: 'HTTPS is slow.', reality: 'TLS 1.3 adds one round trip on a new connection and almost nothing on a reused one; symmetric encryption is cheap on modern CPUs.' },
		],
		models: ['think-like-an-attacker', 'boundaries-and-contracts', 'what-if-it-fails'],
	},
}

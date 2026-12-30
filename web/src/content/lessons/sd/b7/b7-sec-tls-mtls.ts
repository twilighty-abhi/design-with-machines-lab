import type { Lesson } from '../../../../types/content.ts'
import { fence, md } from '../b6/md.ts'

const exampleCode = `package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"errors"
	"fmt"
	"io"
	"log"
	"math/big"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"time"
)

// issue creates a certificate for tmpl signed by parent/parentKey (self-signed when parent is nil).
func issue(tmpl, parent *x509.Certificate, parentKey *ecdsa.PrivateKey) (*x509.Certificate, *ecdsa.PrivateKey) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		panic(err)
	}
	if parent == nil {
		parent, parentKey = tmpl, key
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, parent, &key.PublicKey, parentKey)
	if err != nil {
		panic(err)
	}
	cert, err := x509.ParseCertificate(der)
	if err != nil {
		panic(err)
	}
	return cert, key
}

func leaf(serial int64, cn string, usage x509.ExtKeyUsage) *x509.Certificate {
	return &x509.Certificate{
		SerialNumber: big.NewInt(serial),
		Subject:      pkix.Name{CommonName: cn},
		NotBefore:    time.Now().Add(-time.Minute),
		NotAfter:     time.Now().Add(time.Hour), // short-lived: rotation is routine
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{usage},
	}
}

func tlsCert(c *x509.Certificate, k *ecdsa.PrivateKey) tls.Certificate {
	return tls.Certificate{Certificate: [][]byte{c.Raw}, PrivateKey: k, Leaf: c}
}

func main() {
	// 1. A private CA for the mesh (in production: a CA service, not code in main).
	ca, caKey := issue(&x509.Certificate{
		SerialNumber:          big.NewInt(1),
		Subject:               pkix.Name{CommonName: "demo internal CA"},
		NotBefore:             time.Now().Add(-time.Minute),
		NotAfter:              time.Now().Add(24 * time.Hour),
		IsCA:                  true,
		BasicConstraintsValid: true,
		KeyUsage:              x509.KeyUsageCertSign,
	}, nil, nil)
	pool := x509.NewCertPool()
	pool.AddCert(ca)

	// 2. Workload certificates: the server for 127.0.0.1, the client with a SPIFFE ID.
	srvTmpl := leaf(2, "payments", x509.ExtKeyUsageServerAuth)
	srvTmpl.IPAddresses = []net.IP{net.IPv4(127, 0, 0, 1)}
	srvCert, srvKey := issue(srvTmpl, ca, caKey)
	cliTmpl := leaf(3, "orders", x509.ExtKeyUsageClientAuth)
	cliTmpl.URIs = []*url.URL{{Scheme: "spiffe", Host: "example.org", Path: "/ns/prod/sa/orders"}}
	cliCert, cliKey := issue(cliTmpl, ca, caKey)

	// 3. The server requires and verifies a client certificate from our CA.
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// The handshake already verified the chain; now authorize the identity.
		peer := r.TLS.PeerCertificates[0]
		fmt.Fprintf(w, "hello %s (TLS 1.3: %v)", peer.URIs[0], r.TLS.Version == tls.VersionTLS13)
	}))
	srv.TLS = &tls.Config{
		Certificates: []tls.Certificate{tlsCert(srvCert, srvKey)},
		ClientAuth:   tls.RequireAndVerifyClientCert,
		ClientCAs:    pool,
		MinVersion:   tls.VersionTLS13,
	}
	srv.Config.ErrorLog = log.New(io.Discard, "", 0) // keep handshake errors out of the demo output
	srv.StartTLS()
	defer srv.Close()

	client := func(certs []tls.Certificate) *http.Client {
		return &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{
			TLSClientConfig: &tls.Config{RootCAs: pool, Certificates: certs, MinVersion: tls.VersionTLS13},
		}}
	}

	// 4. With a client certificate: mutual authentication succeeds.
	resp, err := client([]tls.Certificate{tlsCert(cliCert, cliKey)}).Get(srv.URL)
	if err != nil {
		panic(err)
	}
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	fmt.Println("with client cert:", resp.StatusCode, string(body))

	// 5. Without one: the handshake is rejected before any handler runs.
	_, err = client(nil).Get(srv.URL)
	fmt.Println("without client cert: rejected =", err != nil)

	// 6. A client that does not trust our CA refuses the server.
	_, err = (&http.Client{Timeout: 5 * time.Second}).Get(srv.URL)
	var unknown x509.UnknownAuthorityError
	fmt.Println("client without the CA: unknown authority =", errors.As(err, &unknown))
}`

const mtlsStarter = `package main

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"net/url"
)

var ErrUnauthorized = errors.New("unauthorized peer")

// ServerConfig returns the tls.Config for an internal mTLS server.
// TODO: require TLS 1.3, and require AND verify a client certificate against clientCAs.
func ServerConfig(cert tls.Certificate, clientCAs *x509.CertPool) *tls.Config {
	return &tls.Config{
		Certificates: []tls.Certificate{cert},
	}
}

// PeerIdentity returns the SPIFFE ID (the first URI SAN with scheme "spiffe")
// of the verified client certificate, if that ID is in allowed.
// TODO: return an error wrapping ErrUnauthorized when there is no peer
// certificate, no spiffe URI, or the ID is not allowed.
func PeerIdentity(cs tls.ConnectionState, allowed map[string]bool) (string, error) {
	if len(cs.PeerCertificates) == 0 {
		return "", nil
	}
	return cs.PeerCertificates[0].Subject.CommonName, nil
}

func main() {
	cert := &x509.Certificate{URIs: []*url.URL{{Scheme: "spiffe", Host: "example.org", Path: "/ns/prod/sa/orders"}}}
	cs := tls.ConnectionState{PeerCertificates: []*x509.Certificate{cert}}
	fmt.Println(PeerIdentity(cs, map[string]bool{"spiffe://example.org/ns/prod/sa/orders": true}))
	fmt.Println(PeerIdentity(tls.ConnectionState{}, nil))
}`

const mtlsSolution = `package main

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"fmt"
	"net/url"
)

var ErrUnauthorized = errors.New("unauthorized peer")

// ServerConfig returns the tls.Config for an internal mTLS server.
func ServerConfig(cert tls.Certificate, clientCAs *x509.CertPool) *tls.Config {
	return &tls.Config{
		Certificates: []tls.Certificate{cert},
		ClientAuth:   tls.RequireAndVerifyClientCert,
		ClientCAs:    clientCAs,
		MinVersion:   tls.VersionTLS13,
	}
}

// PeerIdentity returns the SPIFFE ID (the first URI SAN with scheme "spiffe")
// of the verified client certificate, if that ID is in allowed.
func PeerIdentity(cs tls.ConnectionState, allowed map[string]bool) (string, error) {
	if len(cs.PeerCertificates) == 0 {
		return "", fmt.Errorf("no client certificate: %w", ErrUnauthorized)
	}
	for _, u := range cs.PeerCertificates[0].URIs {
		if u.Scheme != "spiffe" {
			continue
		}
		id := u.String()
		if !allowed[id] {
			return "", fmt.Errorf("%s not allowed: %w", id, ErrUnauthorized)
		}
		return id, nil
	}
	return "", fmt.Errorf("no SPIFFE ID in certificate: %w", ErrUnauthorized)
}

func main() {
	cert := &x509.Certificate{URIs: []*url.URL{{Scheme: "spiffe", Host: "example.org", Path: "/ns/prod/sa/orders"}}}
	cs := tls.ConnectionState{PeerCertificates: []*x509.Certificate{cert}}
	fmt.Println(PeerIdentity(cs, map[string]bool{"spiffe://example.org/ns/prod/sa/orders": true}))
	fmt.Println(PeerIdentity(tls.ConnectionState{}, nil))
}`

const mtlsTest = `package main

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net/url"
	"testing"
)

func TestServerConfig(t *testing.T) {
	pool := x509.NewCertPool()
	c := ServerConfig(tls.Certificate{}, pool)
	if c.ClientAuth != tls.RequireAndVerifyClientCert {
		t.Errorf("ClientAuth = %v, want RequireAndVerifyClientCert", c.ClientAuth)
	}
	if c.ClientCAs != pool {
		t.Error("ClientCAs must be the pool passed in (the internal CA), not nil (which would mean the system roots)")
	}
	if c.MinVersion != tls.VersionTLS13 {
		t.Errorf("MinVersion = %#x, want tls.VersionTLS13", c.MinVersion)
	}
	if len(c.Certificates) != 1 {
		t.Error("the server certificate must be set")
	}
}

func state(uris ...string) tls.ConnectionState {
	cert := &x509.Certificate{}
	for _, s := range uris {
		u, err := url.Parse(s)
		if err != nil {
			panic(err)
		}
		cert.URIs = append(cert.URIs, u)
	}
	return tls.ConnectionState{PeerCertificates: []*x509.Certificate{cert}}
}

var allowed = map[string]bool{"spiffe://example.org/ns/prod/sa/orders": true}

func TestPeerIdentityAllowed(t *testing.T) {
	id, err := PeerIdentity(state("https://orders.example.org", "spiffe://example.org/ns/prod/sa/orders"), allowed)
	if err != nil || id != "spiffe://example.org/ns/prod/sa/orders" {
		t.Errorf("got %q, %v; want the orders SPIFFE ID", id, err)
	}
}

func TestPeerIdentityRejected(t *testing.T) {
	cases := map[string]tls.ConnectionState{
		"no peer certificate": {},
		"no SPIFFE URI":       state("https://orders.example.org"),
		"not in allow list":   state("spiffe://example.org/ns/dev/sa/orders"),
	}
	for name, cs := range cases {
		id, err := PeerIdentity(cs, allowed)
		if !errors.Is(err, ErrUnauthorized) || id != "" {
			t.Errorf("%s: got %q, %v; want \\"\\" and an error wrapping ErrUnauthorized", name, id, err)
		}
	}
}`

export const lesson: Lesson = {
  id: 'b7-sec-tls-mtls',
  moduleId: 'b7-m6-secrets-transport',
  title: 'TLS everywhere and mutual TLS',
  minutes: 14,
  objectives: [
    'Explain what TLS guarantees (confidentiality, integrity, server authentication) and what it does not',
    'Choose where to terminate TLS (edge, load balancer, service) and why internal traffic needs encryption too',
    'Use mutual TLS to give services verifiable workload identities (SPIFFE IDs) and authorize on them',
    'Plan certificate lifecycle: private CAs, short-lived certificates, automated rotation and expiry monitoring',
    'Configure crypto/tls in Go for TLS 1.3 servers and clients that require and verify client certificates',
  ],
  skills: ['security', 'networking'],
  intro: md(
    "TLS protects data in transit: nobody on the path can read it (**confidentiality**) or change it unnoticed (**integrity**), and the client knows it is talking to the server named in the URL (**authentication**), because the server proves possession of the private key for a certificate that a trusted certificate authority (CA) signed for that name.",
    "For years many systems terminated TLS at the edge and sent plain HTTP inside the data center, trusting the network. **Zero trust** drops that assumption: a compromised pod, a misconfigured peering, or a cloud provider's internal network are all places where plaintext can be read. **TLS everywhere** encrypts every hop. **Mutual TLS (mTLS)** goes further: the *client* also presents a certificate, so each service knows exactly which workload is calling it, without passwords or API keys. The hard part is not the handshake; it is issuing, rotating and trusting certificates for thousands of short-lived workloads.",
  ),
  analogy: md(
    "Ordinary TLS is calling your bank's published number: you know it is the bank, the line is private, but the bank does not yet know who you are (you log in afterwards). Mutual TLS is two embassy couriers meeting: each shows a government-issued ID, checked against the same issuing authority, before any envelope changes hands. Short-lived certificates are day passes: if one is stolen it is useless tomorrow, so nobody needs a revocation list.",
  ),
  visual: {
    spec: { kind: 'net', props: { scenario: 'tls-handshake' } },
    caption: md(
      "Simulation (model). The TLS 1.3 handshake: the ClientHello carries key shares, the server answers with its key share, certificate and a signature proving it holds the private key, and application data can flow after one round trip. In mTLS the server also sends a CertificateRequest, and the client answers with its own Certificate and CertificateVerify.",
    ),
  },
  internals: md(
    "### What the handshake establishes (TLS 1.3, RFC 8446)",
    "- **Key exchange**: both sides contribute ephemeral (EC)DHE key shares, so every connection has fresh keys and **forward secrecy**: stealing the server's private key later does not decrypt recorded traffic. TLS 1.3 removed static RSA key exchange, renegotiation and many legacy ciphers, and completes in one round trip.\n- **Server authentication**: the server sends its certificate chain and signs the handshake transcript with its private key. The client verifies the chain up to a trusted root, checks validity dates, and checks that the requested name is in the certificate's **Subject Alternative Names** (a DNS name or IP address).\n- **Client authentication (mTLS)**: the server sends a CertificateRequest; the client sends its chain and a signature. The server verifies it against its configured client CAs.",
    "### What TLS does not do",
    "TLS authenticates the **peer**, not the request: it does not decide whether service A may call `DELETE /accounts` on service B. That is authorization, done after the handshake using the verified identity. TLS also does not protect data at rest or hide metadata such as IPs, timing and sizes.",
    "### Where to terminate",
    "- **At the edge** (CDN, load balancer, ingress): offloads certificates for public names, enables L7 routing, WAF and caching. The proxy sees plaintext, so it is part of your trusted computing base.\n- **Re-encrypt** from the proxy to the service with internal certificates, so no hop is plaintext.\n- **Passthrough** (L4): the service terminates TLS itself; end-to-end, but no L7 features at the proxy.\n- **Service mesh** (Istio, Linkerd): sidecars or node proxies do mTLS between services transparently and rotate certificates automatically; the application speaks plain HTTP to localhost.",
    "### Workload identity with mTLS",
    "Instead of a hostname, an internal certificate can carry a **SPIFFE ID** as a URI SAN, such as `spiffe://example.org/ns/prod/sa/orders`. The SPIFFE standard defines these IDs and the short-lived X.509 documents (SVIDs) that carry them; SPIRE and Istio issue them automatically based on attested properties of the workload (its Kubernetes service account, for example). The receiving service verifies the chain, extracts the ID and checks it against a policy: \"only `orders` may call `payments`\".",
    "### Certificate lifecycle",
    "Internal certificates come from a **private CA** (cert-manager, SPIRE, Vault PKI, a cloud private CA), never from a public CA. Make them **short-lived** (hours to days) and rotate automatically well before expiry; short lifetimes make revocation largely unnecessary, because a stolen key stops working soon anyway. The most common TLS outage is simply an **expired certificate**: monitor expiry dates and alert weeks ahead for anything not automatically rotated.",
  ),
  deepDive: md(
    "### Go's crypto/tls defaults",
    "Go's `crypto/tls` picks safe defaults: TLS 1.2 is the default minimum, TLS 1.3 cipher suites are not configurable (all are considered secure, see the Go blog post on cipher suite ordering), and hybrid post-quantum key exchange (X25519MLKEM768) is enabled by default since Go 1.24. Go 1.27 adds ML-DSA signature support in TLS 1.3 and the `ConnectionState.LocalCertificate` field. Setting `MinVersion: tls.VersionTLS13` on internal services you control is reasonable; for public endpoints, check what your clients support.",
    "### Hot certificate rotation",
    "Instead of loading a certificate once, set `GetCertificate` (server) or `GetClientCertificate` (client) and return the current certificate from an atomically swapped pointer that a background loop refreshes from disk or the CA. New handshakes pick up the new certificate; existing connections are unaffected. The trust bundle (CA pool) also rotates: during a CA rollover, trust old and new CAs at the same time.",
    "### Certificate-bound tokens",
    "RFC 8705 defines OAuth 2.0 mTLS client authentication and **certificate-bound access tokens**: the token records a hash of the client certificate, so a stolen token is useless without the matching private key.",
  ),
  architecture: {
    spec: {
      kind: 'arch',
      props: {
        title: 'TLS at the edge, mTLS inside',
        design: {
          nodes: [
            { id: 'user', kind: 'client', label: 'Browser', x: 70, y: 280 },
            { id: 'lb', kind: 'load-balancer', label: 'Edge LB / ingress', x: 260, y: 280, replicas: 2, config: { certificate: 'public CA (ACME), 90 days', 'min TLS': '1.2', 're-encrypt': true } },
            { id: 'orders', kind: 'go-service', label: 'orders', x: 500, y: 180, replicas: 3, config: { identity: 'spiffe://example.org/ns/prod/sa/orders', 'cert lifetime': 'hours, auto-rotated' } },
            { id: 'pay', kind: 'go-service', label: 'payments', x: 760, y: 180, replicas: 2, config: { 'ClientAuth': 'RequireAndVerifyClientCert', 'allowed callers': 'orders' } },
            { id: 'db', kind: 'postgres', label: 'payments DB', x: 760, y: 420, config: { sslmode: 'verify-full' } },
            { id: 'ca', kind: 'external-api', label: 'Private CA (SPIRE / cert-manager)', x: 500, y: 470 },
            { id: 'mon', kind: 'monitoring', label: 'Cert expiry alerts', x: 260, y: 500 },
          ],
          edges: [
            { id: 'e1', from: 'user', to: 'lb', protocol: 'https' },
            { id: 'e2', from: 'lb', to: 'orders', protocol: 'https', label: 'TLS (re-encrypted)' },
            { id: 'e3', from: 'orders', to: 'pay', protocol: 'grpc', label: 'mTLS' },
            { id: 'e4', from: 'pay', to: 'db', protocol: 'sql', label: 'TLS, verify server name' },
            { id: 'e5', from: 'orders', to: 'ca', protocol: 'https', async: true, label: 'renew SVID' },
            { id: 'e6', from: 'pay', to: 'ca', protocol: 'https', async: true, label: 'renew SVID' },
            { id: 'e7', from: 'ca', to: 'mon', protocol: 'otlp', async: true },
          ],
          flows: [
            {
              id: 'f1',
              name: 'Checkout call across trust boundaries',
              steps: [
                { edge: 'e1', note: 'Public TLS: the browser verifies the LB certificate for the public name.' },
                { edge: 'e2', note: 'The LB terminates and re-encrypts to orders, so no hop is plaintext.' },
                { edge: 'e3', note: 'mTLS: both sides present SPIFFE certificates from the private CA; payments checks that the caller is orders before running any handler logic.' },
                { edge: 'e4', note: 'The database connection is TLS too, verifying the server certificate and name.' },
                { edge: 'e4', reverse: true },
                { edge: 'e3', reverse: true },
                { edge: 'e2', reverse: true },
                { edge: 'e1', reverse: true },
              ],
            },
          ],
        },
      },
    },
    caption: md(
      "Each edge is a trust boundary with its own credential: a public certificate at the edge, private-CA workload certificates inside. The CA renews certificates continuously; expiry monitoring catches anything the automation missed.",
    ),
  },
  tradeoffs: md(
    "### Mesh vs in-process mTLS",
    "A service mesh gives mTLS to every service in every language without code changes, plus uniform policy and rotation; it costs extra proxies (latency, memory, operational complexity) and a control plane to run. In-process mTLS with `crypto/tls` has no extra hop and lets the code see the peer identity directly, but each service must load, rotate and verify certificates correctly. Many teams use a mesh for the fleet and in-process TLS only where a mesh cannot reach.",
    "### Terminate at the edge vs end to end",
    "Terminating at the load balancer enables routing, WAF and caching, and centralizes public certificates. End-to-end (passthrough) keeps plaintext out of shared infrastructure but loses L7 features. Re-encryption is the usual compromise: the proxy sees plaintext briefly in memory, but no network hop is plaintext.",
    "### Short-lived certificates vs revocation",
    "Revocation (CRLs, OCSP) is notoriously unreliable in practice and adds a dependency at handshake time. Short-lived certificates make it mostly unnecessary, at the cost of a CA that must be highly available: if issuance is down for longer than a certificate lifetime, services start failing.",
  ),
  example: {
    runnable: true,
    code: exampleCode,
    expectedOutput: `with client cert: 200 hello spiffe://example.org/ns/prod/sa/orders (TLS 1.3: true)
without client cert: rejected = true
client without the CA: unknown authority = true`,
  },
  walkthrough: [
    { lines: [22, 40], text: "`issue` generates a P-256 ECDSA key and has `x509.CreateCertificate` sign the template with the parent's key. With no parent, the certificate signs itself: that is how a root CA is born. Since Go 1.26 the key generators always use a secure random source." },
    { lines: [42, 55], text: "`leaf` builds a workload certificate template valid for one hour (short-lived on purpose), with `ExtKeyUsage` limiting it to server or client authentication. `tlsCert` packages a certificate and key as a `tls.Certificate`." },
    { lines: [57, 70], text: "A private CA: `IsCA` with `KeyUsageCertSign`. Its certificate goes into a `CertPool`, which both sides will trust. In production this CA is SPIRE, cert-manager or a cloud private CA, and its key is never in application code." },
    { lines: [71, 77], text: "The server certificate is for IP `127.0.0.1` (the client checks the name it dialed against the SANs). The client certificate carries a **SPIFFE ID** as a URI SAN: its workload identity." },
    { lines: [79, 94], text: "The server requires TLS 1.3 and `RequireAndVerifyClientCert` against the CA pool. By the time the handler runs, the chain is verified, so it can read `r.TLS.PeerCertificates[0]` and authorize on the identity. The error log is silenced to keep handshake failures out of stdout." },
    { lines: [95, 99], text: "Clients trust the private CA via `RootCAs` (not the system roots), optionally present a certificate, and have a timeout like any production client." },
    { lines: [101, 117], text: "Three outcomes: with a client certificate the request succeeds and the handler sees the SPIFFE ID; without one the server aborts the handshake, so no handler code runs; a client that does not trust the private CA refuses the server with an `x509.UnknownAuthorityError`." },
  ],
  failureExperiment: {
    spec: { kind: 'net', props: { scenario: 'tls-handshake' } },
    instructions: md(
      "**In the Go example (real execution):**",
      "1. On line 87 change `tls.RequireAndVerifyClientCert` to `tls.RequestClientCert`. The certificate-less client now succeeds, and the handler panics on `PeerCertificates[0]` (the panic is recovered by `net/http`, so the client sees an error). Lesson: anything weaker than `RequireAndVerifyClientCert` means the handler must not assume an identity exists.\n2. Restore it, then change the server's `IPAddresses` on line 73 to `net.IPv4(10, 0, 0, 1)`. Every request now fails with a certificate error: the client checks that the name it dialed is in the certificate. Never \"fix\" this with `InsecureSkipVerify`.\n3. In `leaf`, set `NotAfter: time.Now().Add(-time.Second)`. Every handshake fails with an expiry error. Certificate expiry is the most common TLS outage; it is why rotation is automated and expiry is monitored.",
    ),
  },
  production: md(
    "### Server and client checklist",
    fence(`srv := &http.Server{
	Addr:              ":8443",
	ReadHeaderTimeout: 5 * time.Second,
	TLSConfig: &tls.Config{
		MinVersion: tls.VersionTLS13,
		ClientAuth: tls.RequireAndVerifyClientCert,
		ClientCAs:  trustBundle.Load(), // rotated during CA rollovers
		GetCertificate: func(*tls.ClientHelloInfo) (*tls.Certificate, error) {
			return current.Load(), nil // swapped by a renewal loop before expiry
		},
	},
}
log.Fatal(srv.ListenAndServeTLS("", "")) // certificates come from TLSConfig`),
    "- Never set `InsecureSkipVerify: true` outside a test; if you need a private CA, put it in `RootCAs`.\n- Verify the peer name: for databases, use the driver's full verification mode (PostgreSQL `sslmode=verify-full`).\n- Export certificate expiry as a metric and alert well ahead; test rotation in staging; plan CA rollovers with overlapping trust bundles.\n- Use HSTS on public sites so browsers never downgrade to HTTP, and redirect port 80 to 443.\n- Treat TLS private keys as secrets (previous lesson): mounted files with restricted access, never in images.",
  ),
  mistakes: [
    {
      title: 'Disabling verification to make an error go away',
      wrong: `tr := &http.Transport{TLSClientConfig: &tls.Config{InsecureSkipVerify: true}}`,
      right: `pool := x509.NewCertPool()
pool.AppendCertsFromPEM(internalCAPEM)
tr := &http.Transport{TLSClientConfig: &tls.Config{RootCAs: pool}}`,
      explanation: "`InsecureSkipVerify` keeps the encryption but removes authentication, so any machine in the path can present its own certificate and read everything (a man-in-the-middle). Fix the trust instead: add the internal CA to `RootCAs`, or fix the certificate's SANs.",
    },
    {
      title: 'Requesting a client certificate without requiring it',
      wrong: `ClientAuth: tls.RequestClientCert, // or VerifyClientCertIfGiven`,
      right: `ClientAuth: tls.RequireAndVerifyClientCert,
ClientCAs:  internalCAs,`,
      explanation: "With the weaker modes the handshake succeeds without a certificate (and with `RequestClientCert`, without verifying one that is sent). Code that then reads `PeerCertificates[0]` either panics or trusts an unverified certificate.",
    },
    {
      title: 'Treating a verified certificate as authorization',
      explanation: "mTLS proves *who* is calling, not *what* they may do. If every workload certificate from the mesh CA can call every endpoint, a compromised low-value service can call `payments`. Authorize on the peer identity (SPIFFE ID) per service or per route, like any other authorization decision.",
    },
    {
      title: 'Long-lived certificates rotated by hand',
      explanation: "A five-year internal certificate that someone renews manually is an outage waiting for that person's vacation, and a long window for a stolen key. Automate issuance and renewal (ACME, cert-manager, SPIRE), keep lifetimes short and monitor expiry.",
    },
  ],
  bestPractices: [
    "Encrypt every hop, including internal service-to-service and database traffic; do not rely on network location for trust.",
    "Use mTLS (via a mesh or crypto/tls) for workload identity, and authorize on the verified identity, not just on a successful handshake.",
    "Issue internal certificates from a private CA, keep them short-lived, and rotate automatically with GetCertificate or a mesh.",
    "Never use InsecureSkipVerify in production code; add the right CA to RootCAs instead.",
    "Monitor certificate expiry and rehearse CA rollovers with overlapping trust bundles.",
  ],
  quiz: [
    {
      kind: 'mcq',
      prompt: "Which property does **forward secrecy** in TLS 1.3 give you?",
      options: [
        'Certificates never need to be rotated',
        'Recorded traffic cannot be decrypted later even if the server private key is stolen',
        'The client is always authenticated',
        'Traffic metadata such as IP addresses is hidden',
      ],
      answer: 1,
      explanation: "Session keys come from ephemeral (EC)DHE shares that are discarded; the certificate key only signs the handshake. Stealing it later lets an attacker impersonate the server from then on, but not decrypt past sessions.",
    },
    {
      kind: 'findbug',
      prompt: "This internal client keeps failing with `x509: certificate signed by unknown authority`. A teammate's fix is below. Which line makes it insecure?",
      code: `func newClient(caPEM []byte) *http.Client {
	pool := x509.NewCertPool()
	pool.AppendCertsFromPEM(caPEM)
	return &http.Client{
		Timeout: 5 * time.Second,
		Transport: &http.Transport{
			TLSClientConfig: &tls.Config{
				RootCAs:            pool,
				InsecureSkipVerify: true,
			},
		},
	}
}`,
      bugLines: [9],
      explanation: "`InsecureSkipVerify` disables chain and name verification entirely, making `RootCAs` pointless and allowing man-in-the-middle attacks. The right fix is to make sure the correct internal CA is in `caPEM` (and check `AppendCertsFromPEM`'s boolean result).",
    },
    {
      kind: 'mcq',
      prompt: "A server uses `ClientAuth: tls.RequireAndVerifyClientCert` with the mesh CA. Which statement is true?",
      options: [
        'Every client with a mesh certificate is authorized for every endpoint',
        'The handshake guarantees a verified client chain; the server must still decide what that identity may do',
        'The server no longer needs its own certificate',
        'Client certificates replace the need for timeouts',
      ],
      answer: 1,
      explanation: "mTLS is authentication. Authorization (which SPIFFE IDs may call which routes) is a separate check after the handshake.",
    },
    {
      kind: 'mcq',
      prompt: "Why do service meshes typically issue workload certificates that live only hours?",
      options: [
        'Short lifetimes make handshakes faster',
        'A stolen key is useful only briefly, which makes revocation largely unnecessary; automation makes frequent renewal cheap',
        'TLS 1.3 forbids certificates longer than a day',
        'Browsers reject long-lived certificates',
      ],
      answer: 1,
      explanation: "Revocation checking is unreliable in practice; short lifetimes bound the damage instead. The trade-off is a dependency on an always-available CA.",
    },
  ],
  exercises: [
    {
      id: 'b7-tls-ex1',
      title: 'mTLS server config and SPIFFE authorization',
      kind: 'complete',
      difficulty: 'medium',
      prompt: md(
        "Two pieces of an internal mTLS server:",
        "1. `ServerConfig(cert, clientCAs)` returns a `*tls.Config` that serves `cert`, requires TLS 1.3, and **requires and verifies** a client certificate against `clientCAs`.\n2. `PeerIdentity(cs, allowed)` returns the SPIFFE ID (the first URI SAN with scheme `spiffe`, as `u.String()`) of the first peer certificate if it is in `allowed`. If there is no peer certificate, no SPIFFE URI, or the ID is not allowed, return `\"\"` and an error that wraps `ErrUnauthorized`.",
        "The tests build `tls.ConnectionState` values directly, as a handler would see them in `r.TLS` after the handshake verified the chain.",
      ),
      starter: mtlsStarter,
      solution: mtlsSolution,
      hints: [
        "`tls.RequireAndVerifyClientCert` and `tls.VersionTLS13` are the constants you need; also set `ClientCAs`.",
        "Range over `cs.PeerCertificates[0].URIs` and skip URIs whose `Scheme` is not `spiffe`.",
        "Wrap with `fmt.Errorf(\"...: %w\", ErrUnauthorized)` so callers can use `errors.Is`.",
      ],
      check: { type: 'test', testCode: mtlsTest },
      expectedOutputDescription: "`go test` passes: the config requires TLS 1.3 and verified client certificates, and only allowed SPIFFE IDs are accepted.",
    },
  ],
  realWorld: md(
    "- **SPIFFE/SPIRE** (CNCF) standardizes workload identities as `spiffe://` URIs carried in short-lived X.509 SVIDs, issued after attesting the workload.\n- **Istio** documents automatic mTLS between sidecars, with identities based on Kubernetes service accounts encoded as SPIFFE IDs, and certificates issued and rotated by its control plane.\n- **Let's Encrypt** and the ACME protocol (RFC 8555) made automated issuance of public certificates the norm, with 90-day lifetimes designed to force automation.\n- **cert-manager** automates certificates in Kubernetes from ACME, Vault, or private CA issuers.",
  ),
  goConnection: {
    lessons: ['l7-security-crypto', 'l7-security-web', 'l3-http-server-config', 'l3-http-client-production', 'l7-grpc-interceptors'],
    note: md(
      "Go's `crypto/tls` and `crypto/x509` are complete, pure-Go implementations used by Kubernetes, Istio's control plane and many proxies. `http.Server.TLSConfig`, `http.Transport.TLSClientConfig` and gRPC's `credentials.NewTLS` all take the same `*tls.Config`, and `r.TLS.PeerCertificates` gives handlers the verified peer. For tests, `httptest.NewTLSServer` and `NewUnstartedServer` + `StartTLS` run real TLS on loopback.",
    ),
  },
  summary: [
    'TLS gives confidentiality, integrity and server authentication; TLS 1.3 adds forward secrecy for every connection and a one-round-trip handshake.',
    'Encrypt every hop: terminate at the edge if needed, but re-encrypt inside; zero trust means no plaintext on internal networks.',
    'mTLS authenticates the client too; carry workload identity as a SPIFFE ID and authorize on it after the handshake.',
    'Use a private CA with short-lived, automatically rotated certificates; monitor expiry, the most common TLS outage.',
    'In Go: RequireAndVerifyClientCert + ClientCAs on servers, RootCAs on clients, GetCertificate for rotation, and never InsecureSkipVerify.',
  ],
  furtherReading: [
    { title: 'RFC 8446: The Transport Layer Security (TLS) Protocol Version 1.3', url: 'https://www.rfc-editor.org/rfc/rfc8446', kind: 'spec' },
    { title: 'Go: package crypto/tls', url: 'https://pkg.go.dev/crypto/tls', kind: 'package' },
    { title: 'Go blog: Automatic cipher suite ordering in crypto/tls', url: 'https://go.dev/blog/tls-cipher-suites', kind: 'blog' },
    { title: 'SPIFFE concepts', url: 'https://spiffe.io/docs/latest/spiffe-about/spiffe-concepts/', kind: 'official' },
    { title: 'Istio: Security concepts', url: 'https://istio.io/latest/docs/concepts/security/', kind: 'official' },
    { title: 'OWASP Transport Layer Security Cheat Sheet', url: 'https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html', kind: 'official' },
    { title: 'RFC 8705: OAuth 2.0 Mutual-TLS Client Authentication and Certificate-Bound Access Tokens', url: 'https://www.rfc-editor.org/rfc/rfc8705', kind: 'spec' },
    { title: 'cert-manager documentation', url: 'https://cert-manager.io/docs/', kind: 'official' },
  ],
  glossary: ['sd-tls', 'sd-mtls', 'sd-spiffe-id', 'sd-trust-boundary'],
  thinking: {
    model:
      'TLS answers "is this pipe private and is the other end who the certificate says?", nothing more. mTLS turns every service into a holder of a **short-lived ID card** issued by a CA you run; the hard part is the card factory (issuing, rotating, trusting), not the handshake.',
    questions: [
      'Which hops carry plaintext today, and who could read them (other tenants, a compromised pod, the cloud network)?',
      'Where is TLS terminated, and is traffic re-encrypted after that point?',
      'Who issues certificates, how long do they live, and what renews them before expiry?',
      'After the handshake, what identity do I authorize on, and where is that allow-list?',
      'What alerts fire before a certificate expires?',
    ],
    approach: [
      'Map every hop from client to database and mark each as encrypted or not.',
      'Terminate public TLS at the edge with a public CA, then re-encrypt inside using a private CA.',
      'Give each workload an identity (a SPIFFE ID in the certificate SAN) and require and verify client certificates.',
      'Authorize on that identity per route or method; a valid certificate only says who, not what.',
      'Automate issuance and rotation with lifetimes of hours to days, reload certificates in place, and monitor expiry.',
    ],
    rulesOfThumb: [
      'Expired certificates cause more TLS outages than attackers do; monitor every expiry date you own.',
      'Short-lived certificates make revocation lists mostly unnecessary: a stolen one dies on its own.',
      'InsecureSkipVerify in production code is a bug, even "temporarily"; fix the trust chain instead.',
      'A service mesh moves mTLS out of your code but not out of your responsibility: you still own the authorization policy.',
    ],
    misconceptions: [
      {
        myth: 'Traffic inside our VPC is safe, so internal TLS is optional.',
        reality: 'Zero trust assumes the network is hostile; one compromised workload can read any plaintext it can reach.',
      },
      {
        myth: 'If the client certificate verifies, the caller is allowed.',
        reality: 'Verification proves identity. Authorization is a separate check against what that identity may call.',
      },
    ],
    models: ['boundaries-and-contracts', 'think-like-an-attacker', 'what-if-it-fails'],
  },
}

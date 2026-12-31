// Records URL and URLSearchParams results for backend/internal/weburl. Run:
// backend/tools/bun.sh backend/tools/weburl-vectors.ts backend/internal/weburl/testdata/vectors.json
const inputs = `https://example.com
https://example.com/
HTTPS://EXAMPLE.com:443/A/../B/./c?x=1&y=ä#frag ment
http://example.com:80
http://example.com:8080/a b/"c"/<d>/{e}/^f|g\`h
http://user:pa%20ss@host.test/x
http://user@host.test
http://:pw@host.test/
http://@host.test/
https://a.b/c/%2e%2E/d/%2e/
https://a.b/c/..
https://a.b/c/.
https://a.b//c//d
https://a.b\\c\\d
https:/a.b/c
https:a.b/c
https:///a.b/c
https://
https://?x
http://localhost:3000/cb?code=1&state=2
http://127.0.0.1:0/cb
http://127.1/cb
http://0x7f.1/
http://2130706433/
http://256.1.1.1/
http://1.2.3.4.5/
http://1.2.3.04/
http://1.2.3.08/
http://foo.0x4
http://[::1]:8080/cb
http://[::1]
http://[1:2:0:0:5:0:0:0]/
http://[::ffff:1.2.3.4]/
http://[2001:DB8::1]/
http://[1:0:2:3:4:5:6:7]/
http://[::1/
http://a b/
http://a%20b/
http://a%41b/
http://ä.test/
http://xn--4ca.test/
http://faß.de/
http://EXAMPLE。com/
http://a_b.test/
http://-a-.test/
http://a..b/
http://a.b./
http://example.com:65535/
http://example.com:65536/
http://example.com:/
http://example.com:080/
http://example.com:8a/
com.example.app:/oauth
com.example.app://oauth/callback?x=1
com.example.app:oauth
com.example.app:
myapp://Host/Path/../x
myapp://
myapp:///a/../b
myapp:////a
myapp:/a/b/../..//c
myapp://a b
myapp://h:80/x
myapp://h:80 /x
javascript:alert(1)
data:text/html,<b> x</b>  
data:text/plain,a b ?q#h
blob:https://a.b/uuid
blob:x
about:blank
mailto:me@example.com
urn:isbn:1
file:///etc/passwd
file://host/x
file:C:/x
file:///C|/x/../../y
file://localhost/x
file:x
file:
ftp://x:21/a
ws://x:80/a
wss://x:443/a?b'c"d
https://x/?a'b"c<d>e
custom://x/?a'b"c<d>e
https://x/a?b?c#d#e
https://x/?
https://x/#
https://x/?#
https://x/%
https://x/%zz%4
https://x/😀?😀=😀#😀
  https://x/y  
\thttps://x/\ny\r
//x/y
/x
x
?x
1http://x
ht!tp://x
https://exa mple.com
https://exam#ple.com
https://user:pass:word@x/
https://us er@x/
https://a@b@c/
https://x/a;b=c,d
https://www.example.com/path/to/img.JPG?size=large
https://images.openfoodfacts.org/images/products/761/303/474/3423/front_de.100.400.jpg
https://x.test/a%2Fb/%5C
https://x.test/~a/!$&'()*+,;=:@
https://\u00adx.test/
https://x\u200d.test/
https://10.0.0.7/
https://x.test:443/
https://x.test:8443/`
	.split('\n')
	.map((line) =>
		line
			.replaceAll('\\t', '\t')
			.replaceAll('\\n', '\n')
			.replaceAll('\\r', '\r')
			.replace(/\\u([0-9a-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
	);
const pairs: [string, string][] = [
	['../x', 'https://a.b/c/d/e?q#h'],
	['x', 'https://a.b/c/d/'],
	['', 'https://a.b/c?q#h'],
	['?z', 'https://a.b/c?q#h'],
	['#z', 'https://a.b/c?q#h'],
	['/x/../y', 'https://a.b/c'],
	['//o.test/x', 'https://a.b/c'],
	['\\\\o.test/x', 'https://a.b/c'],
	['https:x', 'https://a.b/c/d'],
	['http:x', 'https://a.b/c/d'],
	['../../../x', 'https://a.b/c'],
	['.', 'https://a.b/c/d'],
	['..', 'https://a.b/c/d'],
	['x:y', 'https://a.b/c'],
	['x', 'mailto:a'],
	['#f', 'mailto:a'],
	['x', 'myapp://h/a/b'],
	['/', 'https://a.b'],
	['x', 'file:///a/b'],
	['/x', 'myapp:/a/b'],
	['a b?c d', 'https://a.b/'],
	['', 'myapp://h']
];
const queries = [
	'',
	'?',
	'a=1&b=2',
	'?a=1&a=2',
	'a',
	'a=',
	'=b',
	'&&a=1&&',
	'a=b=c',
	'a+b=c+d',
	'%zz=%',
	'%C3%A4=%ff',
	'ä=ö',
	'a%20b=%2B',
	'?a=1?b',
	'a=1;b=2',
	"x=~*-._!'()",
	'e=😀',
	'n=\u0000\n'
];
const texts = [
	'',
	'abc',
	'a b',
	'ä',
	'😀',
	'%',
	'%4',
	'%zz',
	'%41',
	'%2F',
	'%2f%3F',
	'%C3%A4',
	'%C3',
	'%c3%28',
	'%FF',
	'%ED%A0%80',
	'%F0%9F%98%80',
	'%C0%80',
	'a%25b',
	'%F5%80%80%80',
	'%F4%90%80%80',
	';/?:@&=+$,#',
	"-_.!~*'()",
	'"<>\\^`{|}',
	'%E2%82',
	'%e2%82%ac'
];
const show = (url: URL | null) =>
	url && {
		href: url.href,
		origin: url.origin,
		protocol: url.protocol,
		username: url.username,
		password: url.password,
		host: url.host,
		hostname: url.hostname,
		port: url.port,
		pathname: url.pathname,
		search: url.search,
		hash: url.hash
	};
const attempt = (fn: () => string) => {
	try {
		return fn();
	} catch (err) {
		if (err instanceof URIError) return null;
		throw err;
	}
};
await Bun.write(
	process.argv[2],
	JSON.stringify(
		{
			urls: inputs
				.map((input) => ({ input, base: null as string | null, url: show(URL.parse(input)) }))
				.concat(pairs.map(([input, base]) => ({ input, base, url: show(URL.parse(input, base)) }))),
			params: queries.map((q) => {
				const p = new URLSearchParams(q);
				return { query: q, entries: [...p], text: p.toString() };
			}),
			coding: texts.map((t) => ({
				text: t,
				encodeURIComponent: encodeURIComponent(t),
				encodeURI: encodeURI(t),
				decodeURIComponent: attempt(() => decodeURIComponent(t)),
				decodeURI: attempt(() => decodeURI(t))
			}))
		},
		null,
		1
	)
);

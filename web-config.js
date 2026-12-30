// The website's copy of the extension page: on a local test server, talk to the local API.
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) self.KLASRUMI_CONFIG.apiBase = 'http://127.0.0.1:8787';

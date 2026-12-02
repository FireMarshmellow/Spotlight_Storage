# Vendored libraries

Served from this folder so the Content-Security-Policy can allow scripts from
the app itself only (`script-src 'self'`). Each file is byte-for-byte the
published release and is still checked with its Subresource Integrity hash in
`templates/index.html`. To update one, download the new release, compute
`sha384-$(openssl dgst -sha384 -binary FILE | openssl base64 -A)` and update
the `integrity` attribute.

| File | Library | Version | License |
|------|---------|---------|---------|
| bootstrap.min.css, bootstrap.bundle.min.js | [Bootstrap](https://getbootstrap.com) (bundle includes Popper) | 5.3.2 | MIT |
| tagify.css, tagify.js | [@yaireo/tagify](https://github.com/yairEO/tagify) | 4.39.0 | MIT |
| lucide.min.js | [Lucide](https://lucide.dev) | 1.70.0 | ISC |
| jquery.min.js | [jQuery](https://jquery.com) | 3.6.4 | MIT |
| cropper.min.css, cropper.min.js | [Cropper.js](https://github.com/fengyuan-chen/cropperjs) | 1.5.12 | MIT |

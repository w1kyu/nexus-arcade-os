# HTTP Client Help

The Nexus HTTP Client lets you test and debug REST API requests right inside Nexus Arcade OS.

## Features

- **Request Builder:** Choose methods (GET, POST, PUT, DELETE, PATCH, HEAD, OPTIONS), set URL parameters, custom headers, auth headers (Bearer, Basic), and a request body (JSON or form text). Load a sample request to start.
- **Environments & Variables:** The sample requests use the built-in variables `{{baseUrl}}` and `{{token}}`. You cannot add your own yet.
- **Response Inspector:** Inspect HTTP status codes, round-trip latency, payload size, response headers, and formatted JSON/HTML bodies.
- **Diagnostics:** If a request fails due to browser CORS policies or being offline, an informative diagnostic card is shown alongside an auto-generated `curl` command.
- **Code Export:** Export any configured request directly as a `curl` shell command or JavaScript `fetch()` snippet.
- **Terminal:** `curl -X POST -H "Accept: application/json" -d "a=1" https://api.example.com/items` sends a request from the Terminal. `-d` sends a POST request with form data unless `-X` and `-H` say something else.

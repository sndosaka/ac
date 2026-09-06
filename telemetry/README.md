# Telemetry

Each file contains the full trace for one car. The application supports both:

- `telemetry/<track>/<car-code>.json`
- `telemetry/<track>/<car-code>.json.gz`

For Git, use `data_light.json` as the catalog and keep the full traces in compressed
`telemetry/*/*.json.gz` sidecar files. The application loads a sidecar lazily when
the corresponding car is opened. A monolithic `data.json` or `data.json.gz` is also
supported for local export and backup.

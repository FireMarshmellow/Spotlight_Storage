# WLED simulator

A container that acts like an ESP32 running WLED, so you can test Spotlight Storage without hardware.
It answers the WLED JSON API (`/json`, `/json/info`, `/json/state`) and has a web page that shows the
LEDs live on your drawer grid.

## Start

```sh
cd wled-simulator
docker compose up --build
```

- Spotlight Storage: <http://localhost:5000> (built from this repo, with its own test database)
- Simulator page: <http://localhost:8080>

In Spotlight Storage, add a WLED node with IP **`172.31.0.10`** and the same rows, columns, start corner
and serpentine direction as on the simulator page. Then locate an item and watch the simulator page.

## Network and ports

If the network `172.31.0.0/24` or a port is already used on your machine, copy `.env.example` to `.env`
in this folder and change the values. Docker Compose reads `.env` on its own, so `docker-compose.yaml`
does not need editing.

| Variable           | Default          | Meaning                                              |
|--------------------|------------------|------------------------------------------------------|
| `WLED_TEST_SUBNET` | `172.31.0.0/24`  | Docker network for the test setup                    |
| `SPOTLIGHT_IP`     | `172.31.0.2`     | Spotlight Storage's address on that network          |
| `WLED_SIM_IP`      | `172.31.0.10`    | First simulator: enter this IP in Spotlight Storage  |
| `WLED_SIM2_IP`     | `172.31.0.11`    | Second simulator (see below)                         |
| `SPOTLIGHT_PORT`   | `5000`           | Spotlight Storage on your computer                   |
| `WLED_SIM_PORT`    | `8080`           | First simulator page on your computer                |
| `WLED_SIM2_PORT`   | `8081`           | Second simulator page on your computer               |
| `PUBLISH_ADDRESS`  | `127.0.0.1`      | `0.0.0.0` to open the ports to your network (phone)  |

All IPs must be inside `WLED_TEST_SUBNET`. After changing the network, run `docker compose down` once
so Docker creates it again with the new range.

## The simulator page

- **Drawers**: the grid numbered the same way Spotlight Storage numbers it. The big number is the LED
  number in Spotlight Storage; the small one is the WLED strip index (LED number − 1).
- **Raw LED strip**: every LED in strip order, including extra LEDs past the last drawer.
- **Layout**: change rows, columns, start corner, serpentine direction, uneven rows (e.g. `6,6,6,3,3`) and the
  LED count while it runs. Changes are saved in the `wled-sim-data` volume.
- **Show real brightness**: off draws lit LEDs at full brightness, so a near-zero `bri` is still visible.
- **Requests received**: the last 40 API calls with their JSON bodies.

## Settings (environment variables)

These set the starting layout. Once you change the layout on the page, the saved one wins; run
`docker compose down -v` to start fresh.

| Variable     | Default          | Meaning                                         |
|--------------|------------------|-------------------------------------------------|
| `WLED_NAME`  | `WLED Simulator` | Name reported in `/json/info`                   |
| `ROWS`       | `9`              | Rows of drawers                                 |
| `COLS`       | `5`              | Columns of drawers                              |
| `START_Y`    | `top`            | `top` or `bottom`: where the strip starts       |
| `START_X`    | `left`           | `left` or `right`: where the strip starts       |
| `SERPENTINE` | `horizontal`     | `horizontal` or `vertical`                      |
| `ROW_LAYOUT` | (empty)          | Drawers per row/column, e.g. `6,6,6,3,3`        |
| `LED_COUNT`  | `0`              | LEDs on the strip; `0` = one per drawer         |
| `PORT`       | `80`             | Listen port (Spotlight Storage always uses 80)  |

## More than one shelf

Start the second simulator with its profile:

```sh
docker compose --profile second-shelf up --build
```

It gets IP `172.31.0.11` (`WLED_SIM2_IP`) and its page is on port 8081 (`WLED_SIM2_PORT`).

## Running Spotlight Storage outside Docker

Run only the simulator and publish it on port 80 of your machine:

```sh
docker build -t wled-sim wled-simulator
docker run --rm -p 80:80 -e ROWS=9 -e COLS=5 wled-sim
```

Then add the WLED node as `127.0.0.1` (or your PC's LAN IP).

## What is simulated

- `on` (including `"t"` to toggle), `bri` (0 switches off), `transition`
- Segment 0: `start`, `stop`, `on`, `bri`, `col`, `fx`, `frz`, and individual LEDs via `i`
  (`[index, colour]`, `[start, stop, colour]` ranges, and bare colours for the next LED; hex strings or `[r,g,b]`)
- Like WLED, the first `i` call blanks the segment and freezes it. Later `i` calls add to what is lit until
  `frz: false`, a new colour or a new effect is sent.
- Effects other than Solid are drawn as a moving rainbow. Other segments, presets, playlists, nightlight,
  UDP sync and the WLED web UI are not simulated.

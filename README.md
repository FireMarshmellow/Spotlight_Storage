# Spotlight Storage - The easy way to find your parts
![Spotlight-stor](https://github.com/user-attachments/assets/65a8ce23-b271-433b-a8d6-596360a2be69)




## Spotlight Storage is from [Mellow Labs](https://github.com/FireMarshmellow/Spotlight_Storage)
On this repo you get a ready to install on windows docker container for the Spotlight_Storage storage system. 
Setup time is less then 10 minutes even for beginner users.

With this you can use any WS2812 or other led's that run [WLED](https://kno.wled.ge/) 

## Videos
The videos are not up to date and the content in them do not match the current Spotlight_Storage version. But they are a good starting point to see it working and how to setup the esp and ws2812 leds.
##
[Main video](https://youtu.be/7C4i-2IqSS4)

[Step by step video](https://youtu.be/QOd1apc0Lpo)

## Hardware i used

[ESP32-C3](https://www.amazon.de/Waveshare-Development-ESP32-S3FH4R2-Castellated-Applications/dp/B0CHYHGYRH/ref=sr_1_3?__mk_de_DE=%C3%85M%C3%85%C5%BD%C3%95%C3%91&crid=3HT19BBR039GT&dib=eyJ2IjoiMSJ9.yV2RTYatG7l54mT4TmFs41gUutfrpBPcC-gNcJjW5yrX18ynT5ARl4Q363-yduVYFbXaiIDiG0O_OKJwcpUODORDJywTWMIIUHu_6GFNiXwqHgM4ZCQqe2FDi0h_BT4InKffRyJEq28FkhdjnfdLetRaF4Uk4hTL-Brc5Qjb8kmWcPcPNoRb4uG-FDWQU1Nj3aow_Y54AF_bpCq7385eE0SDKwWei3MRFSzsHGJvdIg.XqcFwKVecXx0t8aSXZ8k-3qn2ApPvE-6qe_Vg8m5CO4&dib_tag=se&keywords=esp32-s3+mini&qid=1723273994&sprefix=esp32-s3+mini%2Caps%2C92&sr=8-3)

[LEDs](https://www.amazon.de/BTF-LIGHTING-Individuell-adressierbar-Vollfarbiger-DIY-Projekte/dp/B088BPGMXB/ref=sr_1_1_sspa?dib=eyJ2IjoiMSJ9.PnDQdOUPg0UohlqZWxHQ8xYtwlm0N3cqEYbM29-REkcFFp9UB1Dpmwter90G4I3xpW5k3PxKchdsn5po5skd0NmraUfUk1Z0m6hhIzBw8DHe135MoTHnt8yXO20BuzfVKimMGoHR81c-6jKIZwOG8GXNTYY077dAJ_CyzHpVEKXWE1WTF9WiD2xEmnyKsdQoKSUqKqMxmGJsM9DwHy0iucC5qQfnJrEKCsChlFBLzvCyiBcP6sdf3W7pgMddlRcIAkP-XPp3WV2RBak6UxZTPv49qdQzKoJFiCnQfBfhBgY.qLxtFwyIAQ7sA-UBBsXBx2MR-kBGaU0054Z07bD3TGg&dib_tag=se&keywords=Ws2812b+Led+Strip&qid=1723274094&sr=8-1-spons&sp_csd=d2lkZ2V0TmFtZT1zcF9hdGY&psc=1)

## Features
- inventory management
- search
- locate items
- sort items in groups
- set up multible storage locations in different rooms, only wifi is needed.

## Install WLED on ESP devices
1. Go to WLED [installation page ](https://install.wled.me/) and select the latest release and intall it on the esp device.
2. Put in your wifi data.
3. Go to the ip address of your esp, to `Config -> LED Preferences` and set up your led's like in the video.
4. Make note of the esp ip address, you will need it later to put into your Spotlight_Storage settings.

## Installation of Spotlight Storage with `Installation.bat` file

1. Download this Repo as zip and extract it to the location you want to install Spotlight_Storage on your pc. (you can put it anywhere you want e.g. Downloads,Documents,Desktop,C it doesn's matter)
2. Install and start the Docker Desktop https://www.docker.com/products/docker-desktop/
3. Docker Desktop must be startet at least once before, to set it up for the next step.
4. In the location where you have put the Spotlight_Storage folder, open that folder, then doubble click on the file `install.bat` and let the magic happen.
5. Now if everything is correct, it will start a terminal, open Docker Desktop when it is not allready running, build the Spotlight Storage V4-Container and start it.
7. The terminal closes after 5 second automatically
8. That's it, go to `localhost:5000` in any browser, you can now enjoy the easy life with Spotlight Storage.

- To get access to Spotlight Storage over other browsers in your network e.g. with your smartphone you need to find the ip address of your computer, mine is for example 192.168.1.20 and behind the ip adress you need to put in the port 5000 and this is what you put into the browser `http://yourcomputerip:5000`

- Remove or turn off Spotlight Storage System with the `uninstall.bat`, no data will be lost. It just turns off docker container and removes it. If you hit `install.bat` after the `uninstall.bat` it will turn on docker container, build it and you can reach the same page and data as before.

## Installation of Spotlight Storage with docker-compose

The easiest way to install Spotlight Storage is to use Docker Compose.
Below are the steps to get started.
Spotlight Storage requires Docker Compose version 2.x or higher.

### Step 1: Download the required files

Create a new directory to hold the `docker-compose.yml` file.

```bash
mkdir Spotlight_Storage
cd Spotlight_Storage
```

Download the [docker-compose.yml](https://raw.githubusercontent.com/FireMarshmellow/Spotlight_Storage/main/docker-compose.yml) file.

```bash
wget -O docker-compose.yml https://raw.githubusercontent.com/FireMarshmellow/Spotlight_Storage/main/docker-compose.yml
```

or download the files manually from the repository.

### Step 2: Start the application

From the directory where the `docker-compose.yml` file is located, run the following command:

```bash
docker compose up -d
```


## Security

Spotlight Storage is meant for your home network. Out of the box it:

- blocks requests that other websites try to make through your browser, including DNS-rebinding tricks: it answers on IP addresses, `localhost` and local names (`*.local`, `*.lan`, `*.home.arpa`, ...), and on other domain names only when you list them;
- only fetches item images from public addresses, and only talks to WLED controllers on your local network;
- validates everything that is saved or imported, and cleans up uploaded images no item uses any more;
- serves all its scripts itself (no CDNs) under a strict Content-Security-Policy.

Settings for `docker-compose.yaml` (all optional):

| Variable | What it does |
|---|---|
| `SPOTLIGHT_ALLOWED_HOSTS` | Domain names you reach the app at, e.g. through a reverse proxy: `spotlight.example.com`. |
| `SPOTLIGHT_API_TOKEN` | Every API call must send this token. The web page asks for it once; Home Assistant and scripts send `Authorization: Bearer <token>` (or `X-API-Key`). Works together with a login. |
| `SPOTLIGHT_AUTH=basic` + `SPOTLIGHT_AUTH_USER` + `SPOTLIGHT_AUTH_PASSWORD` | Username/password login for the whole app (the browser shows a login box). |
| `SPOTLIGHT_AUTH=proxy` + `SPOTLIGHT_TRUSTED_PROXIES` | Sign in through a login proxy such as authentik, Pangolin or oauth2-proxy (e.g. for Google accounts). The proxy sends the user in `SPOTLIGHT_AUTH_HEADER` (default `Remote-User`); only requests from the trusted proxy addresses/networks count. `SPOTLIGHT_AUTH_ALLOWED_USERS` optionally limits who may sign in. |
| `SPOTLIGHT_ALLOW_PUBLIC_WLED=1` | Allow WLED controllers on non-local addresses. |
| `SPOTLIGHT_MAX_LEDS` | Upper limit for the LED count a WLED controller reports. |
| `SPOTLIGHT_MAX_UPLOADS_MB` | Space for uploaded images (default 1024). |

Too many wrong passwords or tokens from one address are blocked for a few minutes. If the app is reachable by people you don't trust (shared network, port forwarding, reverse proxy), use a login or at least the API token, and HTTPS through your proxy.

The container runs as an unprivileged user with the waitress production server; the program files are read-only for it, and the compose file drops all unneeded Linux capabilities. Running without Docker needs Python 3.10 or newer (`pip install -r requirements.txt`, then `waitress-serve --listen=0.0.0.0:5000 app:app`). Run the tests with `pip install -r requirements-dev.txt` and `pytest`.

## dependencies:

- python 3.6

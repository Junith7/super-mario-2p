# Super Mario Bros — 2-Player Online (Render + Termux)

## Features
- **Online 2-Player Netplay** via Room Codes (`Create Room` -> share 4-letter code or invite link -> `Join Room`).
- **Original ROM Included**: Your uploaded `Super Mario Bros. (Japan, USA).nes` is already placed in `roms/mario.nes`.
- **Mobile Touch Controls + Desktop Keyboard**: Works smoothly on Android phones and PCs.
- **2P Co-op / Turn Modes**:
  - **2P Turn Mode (Default)**: Select `2 PLAYER GAME` on the title screen. Player 1 controls Mario (Controller 1) and Player 2 controls Luigi (Controller 2).
  - **Share P1 Mode**: Toggle `Co-op Share P1` in the top bar so Player 2 can also control Mario anytime!

## Deploy to Render (Free Tier)
1. Upload this folder to a GitHub repository (or connect your repo to Render).
2. In Render Dashboard -> **New +** -> **Web Service** -> select your repo.
3. Settings:
   - **Environment**: `Node`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
4. Click **Create Web Service**. Once live, you'll get a URL like `https://super-mario-2p.onrender.com`.

## Add to Termux Game List
1. Copy `termux-launch.sh` to Termux (or add the command directly to your game list menu).
2. Edit `RENDER_URL` inside `termux-launch.sh` with your Render URL.
3. Run `chmod +x termux-launch.sh` and launch it from your Termux game menu!

#!/usr/bin/env bash
# Assemble les images et le son : version WhatsApp (moins de 16 Mo) et version haute qualité.   bash assembler.sh
set -euo pipefail
cd "$(dirname "$0")"
COUL="scale=in_color_matrix=bt601:in_range=pc:out_color_matrix=bt709:out_range=tv:flags=accurate_rnd+full_chroma_int,format=yuv420p"
TAGS="-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv"
META="-metadata title=Murya -movflags +faststart -t 59.9"
IMAGES="-f concat -safe 0 -i parties/liste.txt"
WA="-c:v libx264 -preset slow -b:v 1840k -maxrate 3M -bufsize 6M -profile:v high $TAGS -passlogfile parties/passe"
(
  ffmpeg -v error -y $IMAGES -vf "$COUL,hqdn3d=1:1:3:3" $WA -pass 1 -an -t 59.9 -f null -
  ffmpeg -v error -y $IMAGES -i mix.wav -map 0:v -map 1:a -vf "$COUL,hqdn3d=1:1:3:3" $WA -pass 2 \
    -c:a aac -b:a 144k $META murya-presentation.mp4
) &
A=$!
ffmpeg -v error -y $IMAGES -i mix.wav -map 0:v -map 1:a -vf "$COUL" -c:v libx264 -preset medium -crf 17 \
  -profile:v high $TAGS -c:a aac -b:a 256k $META murya-presentation-hd.mp4
wait $A
ls -l murya-presentation.mp4 murya-presentation-hd.mp4

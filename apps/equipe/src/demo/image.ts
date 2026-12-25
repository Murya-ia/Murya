// Image d'exemple du mode démo : une place de marché, dessinée.

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <rect width="800" height="500" fill="#F6E7CF"/><rect y="340" width="800" height="160" fill="#E3B27C"/>
  <circle cx="660" cy="100" r="50" fill="#F2A65A"/>
  <path d="M90 200h260l-30-60H120z" fill="#0F5C4A"/><path d="M110 200v160M330 200v160" stroke="#113D2F" stroke-width="10"/>
  <path d="M430 230h260l-30-60H460z" fill="#C8553D"/><path d="M450 230v150M670 230v150" stroke="#113D2F" stroke-width="10"/>
  <rect x="100" y="300" width="240" height="70" fill="#8A5A34"/><rect x="440" y="320" width="240" height="70" fill="#8A5A34"/>
  <g fill="#F2A65A"><circle cx="150" cy="290" r="18"/><circle cx="190" cy="290" r="18"/><circle cx="230" cy="290" r="18"/></g>
</svg>`;

export const DEMO_IMAGE = `data:image/svg+xml,${encodeURIComponent(SVG)}`;

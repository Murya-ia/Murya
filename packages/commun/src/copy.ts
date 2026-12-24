/**
 * Copie un texte (un lien). Le presse-papiers moderne est absent des vieux téléphones et interdit
 * dans certaines applications : l'ancienne méthode, une sélection invisible, y marche encore.
 * Faux si le navigateur refuse les deux : à l'appelant de montrer le texte.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true; // pas de clavier qui s'ouvre
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.appendChild(field);
    field.select();
    field.setSelectionRange(0, text.length); // vieux iPhone : select() ne suffit pas
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      // Copie interdite.
    }
    document.body.removeChild(field);
    return copied;
  }
}

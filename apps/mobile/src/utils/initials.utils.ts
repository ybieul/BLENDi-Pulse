// Iniciais do nome (até duas letras, maiúsculas; "?" sem nome). Usadas pela
// foto do Perfil (sem foto) e, desde o CP-R1, pelo avatar da Home.
export function getInitials(fullName: string): string {
  const initials = fullName
    .trim()
    .split(/\s+/)
    .map(word => word[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('');

  return initials.length > 0 ? initials.toUpperCase() : '?';
}

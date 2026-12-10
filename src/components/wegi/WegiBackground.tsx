// Wegi v2: dezelfde achtergrond als de oude lobby en spelpagina (dominofoto met donkere laag).
export const WEGI_BG = '/lovable-uploads/07b47c70-696f-408c-9981-c04375940eea.png';

export function WegiBackground() {
  return (
    <>
      <div className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center" style={{ backgroundImage: `url('${WEGI_BG}')` }} aria-hidden="true" />
      <div className="pointer-events-none fixed inset-0 -z-10 bg-black/60 backdrop-blur-sm" aria-hidden="true" />
    </>
  );
}

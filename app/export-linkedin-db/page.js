import ExportLinkedinDb from "@/components/ExportLinkedinDb";

export const metadata = { title: "Export LinkedIn DB · Ariane Outreach" };

export default function ExportPage() {
  return (
    <>
      <div className="top">
        <div>
          <p className="eye">Export LinkedIn DB</p>
          <h1>Exporter la prospection</h1>
          <p className="lead">Chargez le fichier de suivi des campagnes LinkedIn : il est converti au format d’import des relations LinkedIn, avec les colonnes de suivi en plus. Exportez toute la base ou seulement ce qui a changé depuis le dernier export.</p>
        </div>
      </div>
      <ExportLinkedinDb />
    </>
  );
}

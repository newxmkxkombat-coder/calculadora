import React, { useState } from 'react';
import { chooseCloudCopy, choosePhoneCopy, connectCloud, disconnectCloud, uploadNow, useCloudSync } from '../../services/cloudSync';
import { CloudIcon } from '../icons';
import { Button, SectionCard, inputClass, labelClass } from '../ui';

const formatSize = (bytes: number) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`);

/** Tarjeta "Copia en la nube" (pestaña Más): pegar la llave, ver si todo está subido, y elegir qué copia usar. */
export const CloudSyncCard: React.FC = () => {
  const cloud = useCloudSync();
  const [tokenInput, setTokenInput] = useState('');

  const badge = (() => {
    const pill = 'text-xs font-bold px-2 py-0.5 rounded-full whitespace-nowrap';
    switch (cloud.status) {
      case 'saved': return <span className={`${pill} bg-good/15 text-good`}>Guardado en la nube</span>;
      case 'pending': return <span className={`${pill} bg-warn/15 text-warn`}>Pendiente de subir</span>;
      case 'uploading': return <span className={`${pill} bg-info/15 text-info`}>Subiendo...</span>;
      case 'checking': return <span className={`${pill} bg-info/15 text-info`}>Revisando...</span>;
      case 'choose': return <span className={`${pill} bg-warn/15 text-warn`}>Debes elegir</span>;
      case 'error': return <span className={`${pill} bg-bad/15 text-bad`}>Pendiente de subir</span>;
      default: return <span className={`${pill} bg-raised/70 text-muted`}>Apagada</span>;
    }
  })();

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault();
    const value = tokenInput;
    setTokenInput(''); // la llave no se deja visible en pantalla
    void connectCloud(value);
  };

  const handleUseCloud = () => {
    if (window.confirm('Se van a REEMPLAZAR los datos de este celular por la copia de la nube.\n\n¿Quieres continuar?')) chooseCloudCopy();
  };
  const handleUsePhone = () => {
    if (window.confirm('Se va a REEMPLAZAR la copia de la nube por los datos de este celular.\n(GitHub guarda las versiones viejas, pero recuperarlas no es fácil.)\n\n¿Quieres continuar?')) choosePhoneCopy();
  };
  const handleDisconnect = () => {
    if (window.confirm('Se quita la llave de este celular y deja de subir tus cambios. La copia en GitHub NO se borra.\n\n¿Quieres continuar?')) disconnectCloud();
  };

  return (
    <SectionCard title="Copia en la nube" icon={<CloudIcon />} tone="info" badge={badge}>
      {cloud.status === 'off' && (
        <form onSubmit={handleConnect}>
          <p className="text-sm text-muted mb-4">
            Pega aquí tu llave de GitHub y la app guardará sola todos tus datos (también las fotos) en tu repositorio
            privado <b>calculadora-datos</b>. En un celular nuevo, pegas la misma llave y recuperas todo.
          </p>
          <label className={labelClass} htmlFor="cloud-token">Llave (empieza por github_pat_)</label>
          <input
            id="cloud-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            className={inputClass}
            placeholder="github_pat_..."
            value={tokenInput}
            onChange={e => setTokenInput(e.target.value)}
          />
          <p className="text-xs text-muted mt-2">La llave se guarda solo en este celular. No va en el respaldo ni se le envía a nadie, solo a GitHub.</p>
          <Button variant="primary" type="submit" className="w-full mt-4" disabled={!tokenInput.trim()}>Conectar</Button>
        </form>
      )}

      {cloud.status === 'checking' && <p className="text-sm text-muted">Revisando tu copia en la nube...</p>}

      {cloud.status === 'choose' && cloud.choice && (
        <div>
          <p className="text-sm text-main font-semibold mb-1">
            {cloud.choice.reason === 'first'
              ? 'Ya tienes una copia en la nube, distinta a lo que hay en este celular.'
              : 'La copia de la nube cambió desde otro celular.'}
          </p>
          <p className="text-sm text-muted mb-4">No se reemplazó nada. Elige cuál quieres conservar:</p>
          <div className="space-y-2 mb-4 text-sm">
            <div className="rounded-xl border border-info/30 bg-info/10 p-3">
              <p className="font-bold text-info">Nube</p>
              <p className="text-muted">{cloud.choice.cloudSummary}</p>
            </div>
            <div className="rounded-xl border border-line/60 bg-raised/40 p-3">
              <p className="font-bold text-main">Este celular</p>
              <p className="text-muted">{cloud.choice.phoneSummary}</p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3">
            <Button variant="primary" onClick={handleUseCloud}>Traer la copia de la nube a este celular</Button>
            <Button onClick={handleUsePhone}>Guardar lo de este celular en la nube</Button>
            <Button variant="ghost" onClick={handleDisconnect}>Ahora no (quitar la llave)</Button>
          </div>
        </div>
      )}

      {['saved', 'pending', 'uploading', 'error'].includes(cloud.status) && (
        <div>
          <p className={`text-sm font-semibold ${cloud.status === 'saved' ? 'text-good' : cloud.status === 'error' ? 'text-bad' : 'text-warn'}`}>
            {cloud.status === 'saved' && '✓ Guardado en la nube'}
            {cloud.status === 'uploading' && 'Subiendo tus cambios...'}
            {(cloud.status === 'pending' || cloud.status === 'error') && 'Pendiente de subir'}
          </p>
          <p className="text-xs text-muted mt-1">
            {cloud.lastSavedAt ? `Última copia: ${new Date(cloud.lastSavedAt).toLocaleString('es-CO')}` : 'Todavía no se ha subido ninguna copia.'}
            {cloud.fileSizeBytes ? ` · Tamaño: ${formatSize(cloud.fileSizeBytes)}` : ''}
          </p>
          {!cloud.online && <p className="text-xs text-warn mt-1">Sin internet. Se subirá sola cuando vuelva la señal.</p>}
          {cloud.fileSizeBytes !== null && cloud.fileSizeBytes > 50 * 1048576 && (
            <p className="text-xs text-warn mt-1">Tu copia ya pesa mucho. GitHub acepta hasta 100 MB por archivo: borra fotos viejas que no necesites.</p>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
            {(cloud.status === 'pending' || cloud.status === 'error') && <Button variant="primary" onClick={uploadNow}>Subir ahora</Button>}
            <Button variant="ghost" onClick={handleDisconnect}>Quitar la llave de este celular</Button>
          </div>
        </div>
      )}

      {cloud.message && cloud.status !== 'saved' && cloud.online && (
        <p role="status" className={`mt-4 text-sm font-medium ${cloud.status === 'error' || cloud.status === 'off' ? 'text-bad' : 'text-muted'}`}>{cloud.message}</p>
      )}
    </SectionCard>
  );
};

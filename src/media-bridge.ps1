# Ponte com a central de mídia do Windows (a mesma do painel de volume).
# Lê o que está tocando (Spotify, Chrome, Edge...) e executa comandos que chegam pela entrada padrão.
# Saída: uma linha JSON por mensagem. Entrada: uma linha JSON por comando.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
})[0]
function Await($op, [Type]$t) {
  $task = $asTaskGeneric.MakeGenericMethod($t).Invoke($null, @($op))
  if (-not $task.Wait(3000)) { return $null }
  return $task.Result
}

[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime] | Out-Null
[Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime] | Out-Null
$T_MGR = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$T_PROPS = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$T_STREAM = [Windows.Storage.Streams.IRandomAccessStreamWithContentType]
$AS_READ = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [type[]]@([Windows.Storage.Streams.IInputStream]))
$CT_PROP = [Windows.Storage.Streams.IContentTypeProvider].GetProperty('ContentType')

# Volume geral do Windows (Core Audio)
Add-Type -Language CSharp @'
using System; using System.Runtime.InteropServices;
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
  int f(); int g(); int h(); int i();
  int SetMasterVolumeLevelScalar(float fLevel, Guid pguidEventContext);
  int j(); int GetMasterVolumeLevelScalar(out float pfLevel);
  int k(); int l(); int m(); int n();
  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, Guid pguidEventContext);
  int GetMute(out bool pbMute);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid id, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
public static class PcVolume {
  static IAudioEndpointVolume Vol() {
    var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice dev; en.GetDefaultAudioEndpoint(0, 1, out dev);
    var id = typeof(IAudioEndpointVolume).GUID; object o;
    dev.Activate(ref id, 23, IntPtr.Zero, out o);
    return (IAudioEndpointVolume)o;
  }
  public static float Get() { float v; Vol().GetMasterVolumeLevelScalar(out v); return v * 100f; }
  public static bool Muted() { bool m; Vol().GetMute(out m); return m; }
  public static void Set(float v) { Vol().SetMasterVolumeLevelScalar(Math.Max(0f, Math.Min(1f, v / 100f)), Guid.Empty); if (v > 0) Vol().SetMute(false, Guid.Empty); }
  public static void ToggleMute() { Vol().SetMute(!Muted(), Guid.Empty); }
}
'@

$mgr = Await ($T_MGR::RequestAsync()) $T_MGR
if (-not $mgr) { Write-Output '{"type":"error","message":"central de mídia indisponível"}'; exit 1 }

$chosen = $null      # AppId escolhido na gaveta (vazio = automático)
$lastKey = ''
$artTries = 0
$lastSources = ''
# Console.In é sincronizado (ReadLineAsync travaria); um StreamReader próprio lê sem bloquear o laço.
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)
$pending = $stdin.ReadLineAsync()

function Pick-Session {
  $all = @($mgr.GetSessions())
  if ($chosen) { $s = $all | Where-Object { $_.SourceAppUserModelId -eq $chosen } | Select-Object -First 1; if ($s) { return $s } }
  $playing = $all | Where-Object { $_.GetPlaybackInfo().PlaybackStatus -eq 4 } | Select-Object -First 1
  if ($playing) { return $playing }
  $cur = $mgr.GetCurrentSession(); if ($cur) { return $cur }
  return ($all | Select-Object -First 1)
}

function Out-Json($obj) { [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }

while ($true) {
  # ----- comandos -----
  while ($pending.IsCompleted) {
    $line = $pending.Result
    if ($null -eq $line) { exit 0 }  # o app fechou
    $pending = $stdin.ReadLineAsync()
    try { $c = $line | ConvertFrom-Json } catch { continue }
    $s = Pick-Session
    switch ($c.cmd) {
      'toggle'  { if ($s) { [void]$s.TryTogglePlayPauseAsync() } }
      'next'    { if ($s) { [void]$s.TrySkipNextAsync() } }
      'prev'    { if ($s) { [void]$s.TrySkipPreviousAsync() } }
      'seek'    { if ($s) { [void]$s.TryChangePlaybackPositionAsync([long]([double]$c.arg * 10000000)) } }
      'shuffle' { if ($s) { $on = $s.GetPlaybackInfo().IsShuffleActive; [void]$s.TryChangeShuffleActiveAsync(-not $on) } }
      'repeat'  { if ($s) { $m = [int]$s.GetPlaybackInfo().AutoRepeatMode; $n = @{0 = 2; 2 = 1; 1 = 0 }[$m]; [void]$s.TryChangeAutoRepeatModeAsync($n) } }
      'volume'  { [PcVolume]::Set([float]$c.arg) }
      'mute'    { [PcVolume]::ToggleMute() }
      'source'  { $chosen = [string]$c.arg; $lastKey = '' }
    }
  }

  # ----- fontes disponíveis -----
  $all = @($mgr.GetSessions())
  $src = @($all | ForEach-Object { @{ id = $_.SourceAppUserModelId; playing = ($_.GetPlaybackInfo().PlaybackStatus -eq 4) } })
  $srcJson = ($src | ConvertTo-Json -Compress)
  if ($srcJson -ne $lastSources) { $lastSources = $srcJson; Out-Json @{ type = 'sources'; list = $src; chosen = $chosen } }

  # ----- estado -----
  $s = Pick-Session
  if ($s) {
    $info = $s.GetPlaybackInfo()
    $tl = $s.GetTimelineProperties()
    $props = Await ($s.TryGetMediaPropertiesAsync()) $T_PROPS
    $title = if ($props) { $props.Title } else { '' }
    $artist = if ($props) { $props.Artist } else { '' }
    $playing = ($info.PlaybackStatus -eq 4)
    $pos = $tl.Position.TotalSeconds
    if ($playing -and $tl.LastUpdatedTime.Year -gt 2000) {
      $pos += ([DateTimeOffset]::Now - $tl.LastUpdatedTime).TotalSeconds
    }
    $dur = ($tl.EndTime - $tl.StartTime).TotalSeconds
    if ($dur -gt 0 -and $pos -gt $dur) { $pos = $dur }

    $key = "$($s.SourceAppUserModelId)|$title|$artist"
    if ($key -ne $lastKey) { $artTries = 0 }
    if ($key -ne $lastKey -and $props -and ($artTries -lt 12)) {
      $artTries++
      $art = ''
      if ($props.Thumbnail) {
        $ras = Await ($props.Thumbnail.OpenReadAsync()) $T_STREAM
        if ($ras) {
          # o PowerShell não enxerga os métodos do stream do WinRT direto: vai por reflexão
          $net = $AS_READ.Invoke($null, @($ras))
          $ms = New-Object System.IO.MemoryStream
          $net.CopyTo($ms)
          $type = $CT_PROP.GetValue($ras); if (-not $type) { $type = 'image/png' }
          $art = "data:$type;base64," + [Convert]::ToBase64String($ms.ToArray())
          if ($ms.Length -eq 0) { $art = '' }
          $ms.Dispose(); $net.Dispose()
        }
      }
      # capa às vezes chega atrasada: tenta de novo nas próximas voltas até vir
      if ($art -or $artTries -ge 12) { $lastKey = $key; Out-Json @{ type = 'art'; key = $key; art = $art } }
    }

    Out-Json @{
      type = 'state'; ready = $true; source = $s.SourceAppUserModelId
      title = $title; artist = $artist; album = $(if ($props) { $props.AlbumTitle } else { '' })
      playing = $playing; time = [math]::Max(0, $pos); duration = [math]::Max(0, $dur)
      shuffle = [bool]$info.IsShuffleActive
      repeat = @{ 0 = 'NONE'; 1 = 'ONE'; 2 = 'ALL' }[[int]$info.AutoRepeatMode]
      volume = [PcVolume]::Get(); muted = [PcVolume]::Muted()
    }
  } else {
    Out-Json @{ type = 'state'; ready = $false; title = ''; artist = ''; playing = $false; time = 0; duration = 0; volume = [PcVolume]::Get(); muted = [PcVolume]::Muted() }
  }

  Start-Sleep -Milliseconds 250
}

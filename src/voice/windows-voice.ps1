# Windows' own voice, for windows-voice.js. One line in: the words, as base64 UTF-8. One line out: the sound, as base64
# 48 kHz stereo 16-bit PCM, or "!" and what went wrong. Ends when nothing more can come in.
Add-Type -AssemblyName System.Speech
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Stereo)
$tts = New-Object System.Speech.Synthesis.SpeechSynthesizer
try { $tts.SelectVoiceByHints([System.Speech.Synthesis.VoiceGender]::Male) } catch {}
while ($null -ne ($line = [Console]::In.ReadLine())) {
  try {
    $m = New-Object IO.MemoryStream
    $tts.SetOutputToAudioStream($m, $fmt)
    $tts.Speak([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($line)))
    $tts.SetOutputToNull()
    [Console]::Out.WriteLine([Convert]::ToBase64String($m.ToArray()))
  } catch { [Console]::Out.WriteLine('!' + ($_.Exception.Message -replace '\s+', ' ')) }
  [Console]::Out.Flush()
}

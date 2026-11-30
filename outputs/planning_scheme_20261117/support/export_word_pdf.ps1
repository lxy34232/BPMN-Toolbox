param([Parameter(Mandatory=$true)][string]$InputDocx,
      [Parameter(Mandatory=$true)][string]$OutputPdf,
      [string]$AuditJson='')
$ErrorActionPreference='Stop'
$docPath=(Resolve-Path -LiteralPath $InputDocx).Path
$pdfPath=[System.IO.Path]::GetFullPath($OutputPdf)
$word=$null
$document=$null
try {
    $word=New-Object -ComObject Word.Application
    $word.Visible=$false
    $word.DisplayAlerts=0
    $word.AutomationSecurity=3
    $document=$word.Documents.Open($docPath,$false,$true)
    $document.Repaginate()
    $document.Fields.Update() | Out-Null
    foreach($section in $document.Sections){
        foreach($footer in $section.Footers){ $footer.Range.Fields.Update() | Out-Null }
    }
    $document.ExportAsFixedFormat($pdfPath,17)
    $info=@{pages=$document.ComputeStatistics(2); paragraphs=$document.Paragraphs.Count; pdf=$pdfPath}
    if($AuditJson){
        $records=@()
        foreach($p in $document.Paragraphs){
            $text=$p.Range.Text.Trim([char]13,[char]7)
            if($text){
                $records+=@{text=$text;style=[string]$p.Style.NameLocal; page=$p.Range.Information(3);number=[string]$p.Range.ListFormat.ListString}
            }
        }
        @{summary=$info;paragraphs=$records} | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $AuditJson -Encoding UTF8
    }
    $info | ConvertTo-Json -Compress
} finally {
    if($null -ne $document){$document.Close(0); [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($document)}
    if($null -ne $word){$word.Quit(); [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($word)}
    [GC]::Collect()
    [GC]::WaitForPendingFinalizers()
}

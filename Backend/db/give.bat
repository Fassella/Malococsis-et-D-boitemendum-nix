$site = $site = "https://malococsis-backend.vercel.app/api/token"
$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
Invoke-RestMethod -Uri "$site/api/auth/login" -Method Post -WebSession $s -ContentType "application/json" -Body '{"username":"admin","password":"admin1234"}'
1..10 | ForEach-Object {
    Invoke-RestMethod -Uri "$site/api/admin/tokens" -Method Post -WebSession $s -ContentType "application/json" -Body '{"username":"Henger","amount":100000}'
}
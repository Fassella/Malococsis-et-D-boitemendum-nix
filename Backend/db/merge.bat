@echo off
cd /d C:\Users\roc54\Desktop\Projet\Malococsis-et-D-boitemendum-nix
git fetch origin || goto :err

git checkout master-dev || goto :err
git pull || goto :err
git merge --no-edit feat/casino-jeux || goto :err
git push || goto :err

git checkout Pre-Prod || goto :err
git pull || goto :err
git merge --no-edit master-dev || goto :err
git push || goto :err

git checkout main || goto :err
git pull || goto :err
git merge --no-edit Pre-Prod || goto :err
git push || goto :err

git checkout feat/casino-jeux
echo Tout est merge et pousse.
exit /b 0

:err
echo ERREUR : arret ici, regarde le message au-dessus.
exit /b 1
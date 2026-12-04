git fetch origin

git checkout master-dev
git pull
git merge feat/casino-jeux
git push

git checkout Pre-Prod
git pull
git merge master-dev
git push

git checkout main
git pull
git merge Pre-Prod
git push

git checkout feat/casino-jeux
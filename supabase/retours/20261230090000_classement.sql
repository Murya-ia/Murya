-- Retour arrière de migrations/20261230090000_classement.sql. À lancer à la main, jamais tout seul.
-- Efface les surnoms choisis (et rien d'autre) : à sauvegarder avant, si on veut les remettre.

drop function public.set_nickname_hidden(uuid, boolean);
drop function acces.set_nickname_hidden(uuid, boolean);
drop function public.ranking_overview(text);
drop function acces.ranking_overview(text);
drop function public.voice_set_nickname(text, text);
drop function public.voice_ranking(text);
drop function acces.ranking_scores(text);
drop function acces.week_start();
drop table prive.nicknames;

<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Ein Rezept erstellen</h2>
<p>
	Tippe auf der Seite <strong>Rezepte</strong> auf das Plus, gib dem Rezept einen Namen und füge Zutaten
	aus deiner Lebensmitteldatenbank hinzu. Bissbilanz zählt Kalorien und Makros zusammen und teilt sie
	auf die Portionen auf.
</p>

<HelpShot
	name="recipe-edit"
	alt="Der Rezept-Editor mit Portionen, Fertiggewicht und Zutaten"
	marks={['servings', 'weight', 'add', 'ingredient']}
>
	<li><strong>Gesamtportionen.</strong> Wie viele Portionen das ganze Rezept ergibt.</li>
	<li>
		<strong>Fertiggewicht.</strong> Wiege das fertige Gericht einmal und trag das Gewicht hier ein. Dann
		kannst du deinen Teller in Gramm erfassen, statt Portionen zu schätzen.
	</li>
	<li>
		<strong>Hinzufügen.</strong> Fügt eine weitere Zutat aus deinen Lebensmitteln hinzu.
	</li>
	<li>
		<strong>Zutat.</strong> Ändere Menge oder Einheit, oder entferne sie, auch später noch. Tage, an denen
		du das Rezept schon erfasst hast, ändern sich mit. Dupliziere es deshalb zuerst, wenn du es ab jetzt
		anders kochst.
	</li>
</HelpShot>

<p>
	Um auf einem bereits gekochten Gericht aufzubauen, etwa einer Meal-Prep-Box aus dem Curry von
	gestern, tippe auf <strong>Aus Rezept hinzufügen</strong>, wähle das Rezept und eine Menge in
	Portionen (oder in Gramm, wenn es ein Fertiggewicht hat). Die Zutaten werden übernommen und auf
	diese Menge umgerechnet.
</p>

<h2>Ein Rezept erfassen</h2>
<p>
	Rezepte haben beim <a href="/help/logging">Erfassen</a> einen eigenen Tab. Oder du erfasst eines auf
	seiner Seite:
</p>

<HelpShot
	name="recipe"
	alt="Ein Rezept mit Kalorien, Zutaten und Schritten"
	marks={['menu', 'edit', 'cook', 'amount', 'log']}
>
	<li>
		<strong>Menü.</strong> Dupliziere, teile oder lösche das Rezept. Ein Duplikat ist ein guter Anfang
		für eine Variante.
	</li>
	<li><strong>Bearbeiten.</strong> Öffnet den Editor von oben.</li>
	<li><strong>Kochen starten.</strong> Zeigt die Schritte einzeln, siehe unten.</li>
	<li><strong>Menge.</strong> Wie viele Portionen du gegessen hast.</li>
	<li>
		<strong>Erfassen.</strong> Legt einen Eintrag mit den Kalorien und Makros dieser Menge an.
	</li>
</HelpShot>

<h2>Kochmodus</h2>
<p>
	Im Bereich <strong>Schritte</strong> des Editors steht deine Anleitung. Ordne die Schritte mit den
	Pfeiltasten und gib ihnen auf Wunsch ein Foto. Hat ein Rezept Schritte, öffnet
	<strong>Kochen starten</strong> eine Ansicht im Vollbild, und der Bildschirm bleibt beim Kochen an.
</p>

<HelpShot
	name="recipe-cook"
	alt="Der Kochmodus mit den Zutaten zum Abhaken"
	marks={['check', 'next']}
>
	<li><strong>Zutaten.</strong> Hake sie ab, wenn du sie bereitgestellt hast.</li>
	<li>
		<strong>Weiter.</strong> Geht zum ersten Schritt. Du kannst auch wischen. Am Ende kannst du das Rezept
		direkt erfassen.
	</li>
</HelpShot>

<h2>Rezeptvorschläge</h2>
<p>
	Du weisst nicht, was du kochen sollst? <strong>Rezeptvorschläge</strong> ordnet deine Rezepte danach,
	wie gut sie zum Rest von heute passen. Du kannst sie auch als Bereich auf Heute zeigen.
</p>

<HelpShot
	name="recipe-suggestions"
	alt="Rezeptvorschläge für die heute übrigen Kalorien"
	marks={['left', 'recipe']}
>
	<li><strong>Was heute noch übrig ist</strong>, in Kalorien und Makros.</li>
	<li>
		<strong>Vorschlag.</strong> Das Rezept mit der Menge, die am besten passt. Der Balken zeigt, wie gut.
	</li>
</HelpShot>

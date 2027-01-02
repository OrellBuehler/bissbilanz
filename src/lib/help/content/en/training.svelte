<script lang="ts">
	import HelpShot from '$lib/components/help/HelpShot.svelte';
</script>

<h2>Switching it on</h2>
<p>
	Training is optional and off at first, and the app stays as it is until you turn on
	<strong>Log workouts and cardio</strong> under <strong>Settings → Training</strong>. Then it is
	under <strong>More</strong> on all your devices. You can give it a tab of its own, for each device
	separately, and add a card with the day's workouts to Today, which you place under
	<strong>Dashboard layout</strong> like the others. Turning it off again hides everything and keeps what
	you logged.
</p>

<HelpShot
	name="training"
	alt="The Training page with the buttons to start and to enter a workout and the last workouts"
	marks={['start', 'cardio', 'past', 'exercises', 'history']}
>
	<li><strong>Start workout.</strong> Begins an empty one or repeats one of your last.</li>
	<li><strong>Log cardio.</strong> Enters a run, a ride or a walk afterwards.</li>
	<li><strong>Enter a past workout.</strong> For a workout you did not log while you trained.</li>
	<li><strong>Exercises.</strong> The list of exercises with their muscles and how to do them.</li>
	<li><strong>A workout.</strong> Opens it, to look at it, correct it or do it again.</li>
</HelpShot>

<h2>A strength workout</h2>
<p>
	<strong>Start workout</strong> begins with an empty one, or repeats one of your last. The screen
	shows one set at a time with the weight and repetitions of last time filled in: change what is
	different, tap
	<strong>Done</strong>, and the rest timer starts. Timed exercises such as a plank run a timer
	instead, one side after the other where that applies. You can add sets and warm-ups at any time.
	Tap the name of the exercise to change the rest between sets, the weight step or the note; the
	next workout with it starts with them. <strong>All exercises</strong> lists the whole workout: reorder,
	swap, skip or remove an exercise there, or join it with the next one as a superset. The end of a rest
	sounds while the workout is on the screen; the iPhone and Android apps can also notify you when it is
	not.
</p>

<HelpShot
	name="workout"
	alt="A running workout with the weight, the repetitions and the rest timer"
	marks={['menu', 'exercise', 'values', 'last', 'add', 'rest', 'done']}
>
	<li><strong>Three dots.</strong> All exercises, skipping a set, and finishing the workout.</li>
	<li>
		<strong>Exercise.</strong> Tap its name to change the rest, the weight step or the note.
	</li>
	<li><strong>Weight and reps.</strong> Filled in from last time. Tap a number to type it.</li>
	<li><strong>Last time.</strong> What you did in your last workout with this exercise.</li>
	<li><strong>Add set.</strong> One more set, or a warm-up that does not count.</li>
	<li><strong>Rest.</strong> Shorten it, extend it or skip it.</li>
	<li><strong>Done.</strong> Saves the set and starts the rest.</li>
</HelpShot>

<p>
	After the last set of an exercise Bissbilanz asks how many more repetitions were possible. In
	Settings you can have it ask after every set or never, and show the answer as RPE. The question is
	optional.
</p>
<p>
	Every tap is saved on the device, so a closed app or a lost connection costs you nothing. If you
	forget to finish, Bissbilanz asks after two hours without a set, and ends the workout at its last
	set after a day.
</p>

<h2>Cardio</h2>
<p>
	<strong>Log cardio</strong> takes the activity, the minutes, and if you like the distance and how hard
	it was. From that come your easy, moderate and hard minutes. With a logged body weight you also see
	an estimate of the calories above resting. Workout calories do not change your calorie goal for the
	day.
</p>

<h2>Exercises</h2>
<p>
	The list comes with over 200 exercises, each with its main and helping muscles and a short
	explanation. Search it, or filter by equipment and muscle. If one is missing, add your own with
	<strong>New exercise</strong>. An own exercise you no longer need can be removed from the list;
	the workouts you logged with it stay as they are.
</p>

<h2>Correcting a workout</h2>
<p>
	Open a workout from the history to change its sets, times and notes, to add or remove an exercise,
	to do it again, or to delete it. A workout you did not log at all goes in with
	<strong>Enter a past workout</strong>: give its start and end, then add the exercises. Their sets
	are those of last time, so only what was different needs a change.
</p>

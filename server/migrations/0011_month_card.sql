-- Підсумок місяця тепер картинка: людина сама обирає показники, null = не показувати. У lifts з'явилися weight і reps найкращого підходу.
alter table month_posts add column tonnage double precision, add column sets integer, alter column workouts drop not null;

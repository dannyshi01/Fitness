-- 2026/11/26 訓練內容:4 個動作 + 1 份菜單(單一使用者,取 auth.users 唯一帳號)
-- 影片與圖片請到 App 內各動作的「編輯」上傳。可重複執行(同名動作不會重複建立)。
do $$
declare
  uid uuid := (select id from auth.users order by created_at limit 1);
  mid uuid;
  ex  record;
  pos int := 0;
begin
  insert into public.exercises (user_id, name, cats, tags, equip, source, notes)
  select uid, v.name, v.cats, v.tags, v.equip, '教練', v.notes
  from (values
    ('高跪姿內收肌', array['腿'], array['活動度','動作控制'], '徒手',
     E'・腳趾頭方向要注意:第二根腳趾朝前方\n・重心微微放在前腳,所以前腳脛骨會些微向前倒\n・小腿盡量保持垂直地面'),
    ('風車', array['核心','肩'], array['活動度','動作控制'], '徒手',
     E'・延續前一個動作(高跪姿內收肌)的原則\n・手臂保持伸直、穩定朝向天花板'),
    ('Arm Bar(躺姿手臂伸直轉體)', array['肩','核心'], array['動作控制','矯正穩定'], '徒手',
     E'・要記得是用全身的支撐帶動手臂的穩定'),
    ('棒式', array['核心'], array['動作控制'], '徒手',
     E'・先把上肢撐好,再讓膝蓋離地')
  ) as v(name, cats, tags, equip, notes)
  where not exists (select 1 from public.exercises e where e.user_id = uid and e.name = v.name);

  select id into mid from public.menus where user_id = uid and name = '2026/11/26 訓練';
  if mid is null then
    insert into public.menus (user_id, name) values (uid, '2026/11/26 訓練') returning id into mid;
    for ex in
      select e.id from public.exercises e
      where e.user_id = uid
        and e.name in ('高跪姿內收肌','風車','Arm Bar(躺姿手臂伸直轉體)','棒式')
      order by array_position(array['高跪姿內收肌','風車','Arm Bar(躺姿手臂伸直轉體)','棒式'], e.name)
    loop
      insert into public.menu_items (user_id, menu_id, exercise_id, position) values (uid, mid, ex.id, pos);
      pos := pos + 1;
    end loop;
  end if;
end $$;

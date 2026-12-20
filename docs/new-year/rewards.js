const Rewards = (() => {
  const food = (step,index) => ({
    step, index, key:index===10?'fruit':'dish'+index, type:'food', category:'Блюдо',
    get name(){return index===10?'Мандарины':Supper.reward(index)[0]},
    action:'table', label:'К столу', target:'#deskFood [data-bite="'+index+'"]',
    note:index===10?'Нажми на мандарин, чтобы снять кожуру. Только не оставляй её на столе!':
      'Я поставил блюдо в передний ряд. На столе можно поменять блюда местами.'
  });
  const toy = (step,index) => ({
    step, index, key:index===0?'ball':'toy'+index, type:'toy', category:'Ёлочная игрушка',
    get name(){return index===0?'Стеклянный шар':Fir.reward(index,0)[0]},
    action:'fir', label:'К ёлке', target:'#tree [data-ornament="'+index+'"]',
    note:'Игрушка уже на ёлке. Если захочешь, перевесь её на другую ветку.'
  });
  const disc = (step,game,id) => ({
    step, game, key:game==='snake'?'disc':game, type:'disc', category:'Диск',
    get name(){return Family.names[game]},
    label:'Вставить диск', target:'#'+id, note:'Диск лежит на столе. Вставь его в компьютер, чтобы установить игру.'
  });
  const gear = (step,key,name,label) => ({
    step, key, name, type:key, action:key, category:key==='film'?name:'Подарок',
    label, target:'#room [data-go="'+key+'"]',
    note:{
      sled:'Санки у батареи. Нажми на них, чтобы отправиться на горку.',
      ski:'Лыжи стоят у окна. Нажми на них, чтобы выйти на старт биатлона.',
      ice:'Коньки висят на батарее. Нажми на них, чтобы отправиться на каток.',
      film:'Телевизор уже на тумбе. Включай и попробуй угадать фильм.'
    }[key]
  });
  const all = [
    disc(5,'snake','gameDisc'), food(6,10), gear(7,'sled','Санки','На горку'),
    toy(8,0), food(9,0), gear(10,'film','Телевизор','Включить телевизор'),
    {step:GARLAND_STEP,key:'garland',type:'garland',name:'Гирлянда на ёлке',category:'Гирлянда на ёлке',
      action:'fir',label:'К ёлке',target:'#tree .wire',note:'Гирлянда висит на ёлке. Нажми на ёлку, чтобы зажечь её, погасить или выбрать узор.'},
    toy(12,1), disc(15,'tiles','tilesDisc'), food(16,1), toy(18,2),
    gear(20,'ski','Лыжи и биатлон','На лыжню'), food(23,2), toy(28,3),
    disc(30,'lights','lightsDisc'), food(31,3), toy(35,4), food(39,4),
    gear(40,'ice','Коньки','На каток'), toy(43,5), food(47,5),
    {step:50,key:'tinsel',type:'tinsel',name:'Мишура на ёлку',category:'Подарок',
      action:'fir',label:'К ёлке',target:'#tree .foil',note:'Я украсил ветки мишурой. Нажми на ёлку, чтобы снять её или повесить снова.'},
    toy(55,6),food(60,6),toy(65,7),food(70,7),toy(75,8),food(80,8),food(85,9),toy(90,9),
    {step:100,key:'star',type:'star',name:'Звезда на ёлку',category:'Звезда на ёлку',
      action:'fir',label:'К ёлке',target:'#tree .ruby',note:'Все 100 задач решены! Звезда на верхушке, олени у двери. С Новым годом!'}
  ];
  const excuses = [
    'Выйди на минутку в коридор и посчитай, сколько там оленей. У меня по списку девять, а из-под ёлки почему-то торчит десятый хвост.',
    'Загляни на кухню. Снегурочка спросила, сколько класть горошка в оливье, а я по ошибке ответил «два ведра». Беги, пока она не открыла второе!',
    'Проверь, пожалуйста, коврик у двери. Я вытер ноги, а на коврике остались следы копыт. Кажется, я опять перепутал валенки.',
    'Посмотри в коридоре, кто там звонит. Если это опять олень, скажи ему, что звонок работает. Мы уже поняли.',
    'Сходи на кухню и выключи чайник. Он уже третий раз свистит «В лесу родилась ёлочка», а я всё время вступаю не там.',
    'Проверь, не замёрз ли снеговик на лестничной площадке. Только в квартиру его не пускай. В прошлый раз мы его шваброй собирали.',
    'Загляни в прихожую. Если увидишь там мой мешок, сделай вид, что не видел. Мы играем в прятки.',
    'Сбегай на кухню за ложкой. Маленькой! С большой Снегурочка меня к торту больше не подпускает.',
    'Выйди в коридор и громко досчитай до десяти. Я тут кое-что уронил, и мне нужно понять, насколько хорошо слышно через дверь.',
    'Проверь, не убежали ли мои валенки. Я их на ночь поставил у двери, а утром один уже в лифте ехал.'
  ];
  function place(gift) {
    if(gift.type==='food') Supper.placeDish(gift.index);
    if(gift.type==='toy') Fir.hangToy(gift.index);
    if(gift.type==='tinsel') Fir.addTinsel();
    if(gift.type==='garland') Fir.addGarland();
  }
  return {all,place,excuse:gift=>excuses[all.indexOf(gift)%excuses.length]};
})();

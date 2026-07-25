from openpyxl import Workbook, load_workbook
from openpyxl.utils import get_column_letter
from datetime import datetime

wb = load_workbook("transactions.xlsx")
proceeding = True


def add_transation(wb):
    while True:
        CHEESE = 25
        SKUNK = 10

        date = datetime.now().strftime("%Y-%m-%d %H:%M")
        print("1. Income\n2. Expense\n3. Back to main menu")
        
        select = input("\nEnter choice: ").strip()
        if select == "1":
            ws = get_sheet(wb)
            description = "Purcase"
            type = "income"
            try:
                price = float(input("Enter amount: "))
            except ValueError:
                print("Enter valid amount!")
            ws.append([date, description, '' , price])
            break
        elif select == "2":
            ws = get_sheet(wb)
            description = "Stock and materials"
            type = "expense"  
            try:
                price = float(input("Enter amount: "))
            except ValueError:
                print("Enter valid amount!")
            ws.append([date, description, price])
            break
        elif select == "3":
            main()
 
    wb.save("transactions.xlsx")
    print("Transaction added sucessfully.")

def last_transaction(wb):
    ws = get_sheet(wb)
    last_row = ws.max_row

    print("Here are the last 5 Transactions:")
    print('')
    for t in range(5):
        transaction = ws[f"B{last_row - t}"].value
        date = ws[f"A{last_row - t}"].value 

        if transaction == "Purcase":
            price = ws[f"D{last_row - t}"].value
        elif transaction == "Stock and materials":
            price = ws[f"C{last_row - t}"].value
        else:
            price = ws[f"E{last_row - t}"].value

        print(f"{date}\t{transaction}\t R{price}")


def take_credit(wb):
    ws = get_sheet(wb)
    date = datetime.now().strftime("%Y-%m-%d %H:%M")
    valid = False
    customer = input("Enter customer name: ").strip()
    try:
        price = float(input("Enter amount: "))
    except ValueError:
        print("Enter valid amount!")

    for i in range (2,ws.max_row + 1):
        if ws[f"B{i}"].value == customer + " credit":
            valid = True 
            try:
                ws[f"E{i}"].value += price
            except TypeError:
                ws[f"E{i}"].value = price
            break
            
        
    if valid == False:
        ws.append([date, customer + " credit", '','',price])

    wb.save("transactions.xlsx")
    print("Credit taken")


def repay_credit(wb):
    ws = get_sheet(wb)
    customer = input("Enter customer name: ").strip()
    for i in range (2, ws.max_row + 1):
        if ws[F"B{i}"].value == customer + " credit":
            try:
                price = float(input("Enter amount: "))
                ws[f"D{i}"].value += price
            except TypeError:
                ws[f"D{i}"].value = 0
                ws[f"D{i}"].value += price


            ws[f"E{i}"].value -= price

    wb.save("transactions.xlsx")

    print("Credit cleared.")

    

def summary(wb):
    income = 0
    expenses = 0
    owed =0

    ws = get_sheet(wb)
    for col in range(3, 6):
        for row in range(2, ws.max_row + 1):
            char = get_column_letter(col)
            if char == "C":
                try:
                    expenses += ws[char + str(row)].value
                except TypeError:
                    expenses += 0

            if char == "D":
                try:
                    income += ws[char + str(row)].value
                except TypeError:
                    income += 0
            if char == "E":
                try:
                    owed += ws[char + str(row)].value
                except TypeError:
                    owed += 0

    profit = income - expenses
            
    print("-------Summary-------")
    print(f"\nTotal income: R{income} ")
    print(f"Total expenses: R{expenses} ")
    print(f"Profit/Loss: R{profit}")
    print(f"Money owed: R{owed}")


def proceed_op():
    proceed = input("Do you wish to continue(y/n): ").strip()
    if proceed == 'y':
        proceeding = True
    elif proceed == 'n':
        proceeding = False
    

    

def get_sheet(wb):
    while True:
        sheet_name = input("Enter the name of the sheet you want to access: ")
        if sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            break
        else:
            print("That sheet does not exist.")
            create = input(f"Do you want to create a new sheet titled {sheet_name}? (y/n): ").strip().lower()
            if create == 'y':
                ws = wb.create_sheet(sheet_name)
                ws.append(['Date', 'Description', 'Expense', 'Income', 'Loan'])
                print("Sheet created.")
                break
            elif create == 'n':
                continue  # Ask for sheet name again
            else:
                print("Invalid input. Please enter 'y' or 'n'.")
    return ws

def main(proceeding=True):

    while proceeding:

        print("Welcome to the Transaction keeper\nEnter the number of a option below")
        print("\n1. Add transaction")
        print("2. Monthly summary")
        print("3. Credit")
        print("4. Last Transactions")
        print("5. Exit")

        choice = input("\nEnter choice: ").strip()

        if choice == '1':
            add_transation(wb)
            proceed_op()
           
        elif choice == '2':
            summary(wb)
            proceed_op()

        elif choice == '3':
            print("1. Take credit")
            print("2. Repay credit")
            print("3. Back to main menu")
            action = input("Enter choice: ")
            if action.strip() == "1":
                take_credit(wb)
                proceed_op()
            elif action.strip() == "2": 
                repay_credit(wb)
                proceed_op()
            else:
                main()
            
        elif choice.strip() == "4":
            last_transaction(wb)
            proceed_op()
        
        elif choice.strip() == "5":
            exit()
        else:
            print("Invalid choice, Try again.")


    
if __name__ == "__main__":
    main()
